import { chromium } from "playwright";
import { fork } from "node:child_process";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const directory = mkdtempSync(join(tmpdir(), "shop-audit-"));
const adminPassword = crypto.randomUUID();
const child = fork("server/app.mjs", [], {
  env: {
    ...process.env,
    PORT: "0",
    SHOP_DATA: directory,
    SHOP_ADMIN_PASSWORD: adminPassword,
  },
});
const [port] = await once(child, "message");
const base = "http://127.0.0.1:" + port;
const db = new DatabaseSync(join(directory, "shop.sqlite"), { readOnly: true });
const scalar = (sql, ...args) => Object.values(db.prepare(sql).get(...args))[0];
function session() {
  let cookie = "";
  return async (route = "state", body, expected = 200) => {
    const res = await fetch(base + "/api/" + route, {
      method: body ? "POST" : "GET",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    cookie = res.headers.get("set-cookie")?.split(";")[0] || cookie;
    const data = await res.json();
    if (expected)
      assert.equal(res.status, expected, route + " " + (data.error || ""));
    if (!res.ok) assert.ok(data.error);
    return { ...data, statusCode: res.status };
  };
}
const address = {
  recipient: "测试甲",
  phone: "13800000000",
  location: "测试路一号",
};
const buyer = { name: "buyerOne", password: crypto.randomUUID() };
let browser;
let passes = 0,
  failures = 0;
function check(label, ok, observed = "") {
  console.log(ok ? "PASS" : "FAIL", label, observed);
  if (ok) passes++;
  else failures++;
}
try {
  const [admin, a, b, second] = [session(), session(), session(), session()];
  for (const user of [admin, a, b, second]) await user();
  await admin("login", { name: "admin", password: adminPassword });
  const form = {
    title: "验收品",
    category: "日用",
    image: "/goods/6.jpg",
    description: "验收品说明",
    stock: 12,
    price: 1010,
    active: 1,
  };
  await admin("product", form);
  const p = (await admin()).products.at(-1),
    id = p.id;
  const product = async () => (await admin()).products.find((x) => x.id === id);
  const update = async (patch) =>
    admin("product", { ...(await product()), ...patch });
  check(
    "商品新增并对游客可见",
    p.title === form.title && (await a()).products.some((x) => x.id === id),
  );
  await update({ title: "新名称", price: 1250, stock: 9 });
  const edited = await product();
  check(
    "更新名称、价格和库存",
    edited.price === 1250 &&
      edited.stock === 9 &&
      edited.title === "新名称" &&
      edited.version > p.version,
  );
  await admin("product", { ...p, stock: 888 }, 409);
  check("旧版本不能覆盖库存", (await product()).stock === 9);
  await update({ active: 0 });
  await a("cart", { id, qty: 1 }, 409);
  check("下架隐藏且禁止加购", !(await a()).products.some((x) => x.id === id));
  await update({ active: 1 });
  check(
    "重新上架",
    (await a()).products.some((x) => x.id === id),
  );
  await a("cart", { id, qty: 2 });
  await a("register", buyer);
  check("游客注册后保留购物车", (await a()).cart[0].qty === 2);
  await a("logout", {});
  check("退出后游客看不到原购物车", !(await a()).cart.length);
  await a("cart", { id, qty: 1 });
  await a("login", buyer);
  await second("login", buyer);
  check("登录合并同品种、跨会话可见", (await second()).cart[0].qty === 3);
  await a("cart", { id, qty: 6, expectedQty: 3 });
  await a("cart", { id, qty: 4, expectedQty: 6 });
  await a("cart", { id, qty: 10, expectedQty: 4 }, 409);
  check("加减与超库存保护", (await second()).cart[0].qty === 4);
  await a("cart", { id, remove: true });
  check("删除购物车项", (await second()).cart.length === 0);
  await b("register", { ...buyer, name: "buyerTwo" });
  await b("product", form, 403);
  await b("address", { ...address, phone: "abc" }, 400);
  const { id: addressId } = await a("address", address);
  const { id: spare } = await a("address", {
    ...address,
    location: "测试路二号",
  });
  await a("address", { id: spare, ...address, location: "测试路三号" });
  check(
    "新增和修改地址",
    (await second()).addresses.find((v) => v.id === spare).location ===
      "测试路三号",
  );
  await b("address", { id: spare, remove: true }, 404);
  await b("address", { id: spare, ...address }, 404);
  check(
    "地址隔离与越权拦截",
    !(await b()).addresses.length && (await a()).addresses.length === 2,
  );
  await a("address", { id: spare, remove: true });
  check("删除指定地址", (await second()).addresses.length === 1);
  const order = async () => ({
    addressId,
    address,
    key: crypto.randomUUID(),
    items: (await a()).cart.map(({ id, qty, price }) => ({ id, qty, price })),
  });
  await a("order", await order(), 409);
  const first = (await a()).products[0];
  await a("cart", { id: first.id, qty: 1 });
  await a("cart", { id, qty: 2 });
  let stale = await order();
  await update({ price: 1234 });
  await a("order", stale, 409);
  check("空车和改价阻止下单", (await a()).orders.length === 0);
  stale = await order();
  await update({ active: 0 });
  await a("order", stale, 409);
  check(
    "第二件下架时第一件库存回滚、保留购物车",
    (await a()).products[0].stock === first.stock &&
      (await a()).cart.length === 2,
  );
  await update({ active: 1 });
  const firstRequest = await order();
  const result = await a("order", firstRequest);
  const o = (await second()).orders[0];
  check(
    "多商品订单金额、状态、两行明细",
    o.total === first.price + 2468 &&
      o.items.length === 2 &&
      o.status === "待支付" &&
      o.number === result.number,
    "total=" + o.total,
  );
  check(
    "扣库存并清车",
    (await product()).stock === 7 &&
      (await a()).products[0].stock === first.stock - 1 &&
      !(await a()).cart.length,
  );
  const retry = await second("order", firstRequest);
  check(
    "同笔请求重试",
    retry.number === o.number && (await product()).stock === 7,
  );
  await update({ price: 2500, title: "另一名称" });
  await a("address", { id: addressId, remove: true });
  const prior = (await second()).orders[0];
  check(
    "删地址及改价改名后快照不变",
    prior.address.location === address.location &&
      prior.items.find((v) => v.id === id).title === "新名称" &&
      prior.total === o.total,
  );
  check(
    "买家和商家订单可见范围",
    !(await b()).orders.length && (await admin()).orders.length === 1,
  );
  const { id: currentAddress } = await a("address", address);
  for (let i = 0; i < 20; i++) {
    await a("cart", { id: 1, qty: 1 });
    await a("order", { ...(await order()), addressId: currentAddress });
  }
  check(
    "21 笔订单号和金额核对",
    scalar("SELECT COUNT(DISTINCT number) FROM orders") === 21 &&
      scalar(
        "SELECT count(*) FROM orders o WHERE total != (SELECT sum(price*qty) FROM lines l WHERE l.number=o.number)",
      ) === 0,
  );
  await a("cart", { id, qty: 5 });
  await update({ stock: 2 });
  const reduction = await a("cart", { id, delta: -1 }, 0);
  check(
    "库存从 5 件以上降到 2 件后可以逐步减量",
    reduction.statusCode === 200 && (await a()).cart[0].qty === 4,
    "HTTP " + reduction.statusCode + " remaining=" + (await a()).cart[0].qty,
  );
  await a("cart", { id, delta: -1 });
  await a("cart", { id, delta: -1 });
  await update({ stock: 20 });
  const before = (await a()).cart[0].qty;
  const before2 = (await second()).cart[0].qty;
  assert.equal(before, 2);
  assert.equal(before2, 2);
  await Promise.all([
    a("cart", { id, delta: 1 }),
    second("cart", { id, delta: 1 }),
  ]);
  const latest = (await a()).cart[0].qty;
  check(
    "两个窗口从 2 件分别加 1 件",
    latest === 4,
    "expected=4 actual=" + latest,
  );
  const pending = { ...(await order()), addressId: currentAddress };
  await second("address", {
    ...address,
    id: currentAddress,
    location: "异地测试路九号",
  });
  const changed = await a("order", pending, 0);
  check(
    "结算期间地址被修改需重新确认",
    changed.statusCode === 409 &&
      (await a()).orders.length === 21 &&
      (await a()).cart[0].qty === 4 &&
      (await product()).stock === 20,
    "HTTP " +
      changed.statusCode +
      " stored=" +
      ((await a()).orders.find((x) => x.number === changed.number)?.address
        .location ?? "none"),
  );
  await a("cart", { id, qty: 1, expectedQty: 4 });
  const reused = await a(
    "order",
    {
      ...(await order()),
      addressId: currentAddress,
      address: (await a()).addresses[0],
      key: firstRequest.key,
    },
    0,
  );
  check(
    "同一请求号不同商品应提示确认",
    reused.statusCode === 409 &&
      !reused.number &&
      (await a()).cart[0].qty === 1 &&
      (await product()).stock === 20,
    "HTTP " +
      reused.statusCode +
      " oldNumber=" +
      (reused.number === o.number) +
      " cart=" +
      (await a()).cart.length,
  );
  browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  page.setDefaultTimeout(4000);
  page.on("response", (res) => {
    if (res.status() >= 400) console.log("HTTP", res.url(), res.status());
  });
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("dialog", (d) => d.accept());
  const click = async (selector) => {
    await page.locator(selector).first().click();
    await page.locator("main:not([inert])").waitFor();
  };
  const fill = async (data) => {
    for (const [name, v] of Object.entries(data))
      await page.locator("[name=" + name + "]").fill(v);
  };
  const visit = async (path) => {
    await page.goto(base + "/#" + path);
    await page.locator("main").waitFor();
  };
  const textClick = async (text) => {
    await page.locator("main").getByText(text, { exact: true }).last().click();
    await page.locator("main:not([inert])").waitFor();
  };
  await visit("home");
  await click("article a");
  await textClick("加入购物车");
  await textClick("查看购物车");
  await click('[aria-label="增加数量"]');
  await page.locator(".step").filter({ hasText: "2" }).waitFor();
  await page.locator(".step").getByRole("button", { name: "减少数量" }).click();
  await page.locator("main:not([inert])").waitFor();
  await page.locator(".step").filter({ hasText: "1" }).waitFor();
  await click('[title="删除商品"]');
  await page.getByText("购物车还是空的").waitFor();
  check("浏览器商品详情、加购、增减、删除", true);
  await textClick("去逛逛");
  await click(".circle");
  await page.locator(".cart em").filter({ hasText: "1" }).waitFor();
  await click(".cart");
  await textClick("去结算");
  await textClick("立即注册");
  await page.waitForURL("**/#register/checkout");
  await page.getByRole("heading", { name: "注册账号" }).waitFor();
  await fill({ name: "browserTest", password: crypto.randomUUID() });
  await textClick("注册并登录");
  await page.waitForURL("**/#checkout").catch(async (err) => {
    console.log(page.url(), await page.locator("body").innerText());
    throw err;
  });
  check("无地址时禁止下单", await page.locator("aside button").isDisabled());
  await textClick("新增地址");
  await fill(address);
  await textClick("保存地址");
  await textClick("提交订单");
  await page.getByText("待支付").waitFor();
  await page.reload();
  await page.getByText("待支付").waitFor();
  await textClick("查看订单列表");
  await click("a.line");
  await page.getByRole("heading",{name:"待支付"}).waitFor();
  check("浏览器注册、地址、下单、刷新、列表和详情", true);
  await click(".account");
  await textClick("收货地址");
  await click('[title="编辑地址"]');
  await fill({ recipient: "更新姓名" });
  await textClick("保存地址");
  await page.getByText("更新姓名", { exact: false }).waitFor();
  await click('[title="删除地址"]');
  check("浏览器地址编辑和删除", (await page.locator(".line").count()) === 0);
  await click(".account");
  await textClick("退出登录");
  await page.locator(".showcase").waitFor();
  await click(".account");
  await fill({ name: "admin", password: adminPassword });
  await textClick("登录");
  await page.locator('main a[href="#admin"]').waitFor();
  await textClick("商品管理");
  await textClick("新增商品");
  await fill({
    title: "浏览器验收品",
    price: "10.10",
    stock: "8",
    category: form.category,
    image: form.image,
    description: form.description,
  });
  await textClick("保存商品");
  const row = page.locator(".line").filter({ hasText: "浏览器验收品" });
  await row.getByTitle("编辑商品").click();
  await fill({ price: "12.34", stock: "10" });
  await textClick("保存商品");
  await row.getByText("下架").click();
  await row.getByText("上架").click();
  await row.getByText("下架").waitFor();
  check(
    "浏览器商品新增、改价、库存、上下架",
    scalar(
      "select count(*) from products where title='浏览器验收品' and price=1234 and stock=10 and active=1",
    ) === 1,
  );
  await textClick("全部订单");
  await page.locator("a.line").first().waitFor();
  check(
    "浏览器管理员查看订单",
    (await page.locator("a.line").count()) ===
      scalar("select count(*) from orders"),
  );
  check("浏览器未捕获异常", errors.length === 0);
  check(
    "测试库约束与外键",
    scalar("PRAGMA integrity_check") === "ok" &&
      db.prepare("pragma foreign_key_check").all().length === 0,
  );
  console.log({ passes, failures });
  if (failures) process.exitCode = 1;
} finally {
  await browser?.close();
  db.close();
  child.kill();
}
