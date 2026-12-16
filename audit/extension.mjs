import { chromium } from "playwright";
import { join } from "node:path";
import { fork } from "node:child_process";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { mkdtempSync, mkdirSync } from "node:fs";
import { generateKeyPairSync, sign } from "node:crypto";
import assert from "node:assert/strict";
const dir = mkdtempSync(join(tmpdir(), "fw-extension-"));
const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const secret = crypto.randomUUID();
const child = fork("server/app.mjs", [], {
  execArgv: ["--import", "./audit/sandbox-stub.mjs"],
  env: {
    ...process.env,
    PORT: 0,
    SHOP_DATA: dir,
    SHOP_ADMIN_PASSWORD: secret,
    ALIPAY_APP_ID: "testapp",
    ALIPAY_SELLER_ID: "testseller",
    ALIPAY_PRIVATE_KEY: keys.privateKey.export({
      format: "pem",
      type: "pkcs8",
    }),
    ALIPAY_PUBLIC_KEY: keys.publicKey.export({ format: "pem", type: "spki" }),
  },
});
const [port] = await once(child, "message");
const base = "http://127.0.0.1:" + port;
let browser;
const result = process.argv[2] || "../../work/v2-check";
mkdirSync(result, { recursive: true });
try {
  browser = await chromium.launch();
  const issues = [];
  async function open(name) {
    const page = await browser.newPage({
      viewport: { width: 1300, height: 850 },
    });
    page.on("pageerror", (err) => issues.push(err.message));
    page.on("dialog", (d) => d.accept());
    page.setDefaultTimeout(4000);
    const http = async (path, body, status = 200) => {
      const r = await page.request.fetch(base + "/api/" + path, {
        method: body ? "POST" : "GET",
        data: body,
      });
      const data = await r.json();
      assert.equal(r.status(), status, JSON.stringify(data).slice(0, 100));
      return data;
    };
    const text = async (s) => {
      await page.locator("main").getByText(s, { exact: true }).last().click();
      await page.waitForTimeout(130);
      await page.locator("main:not([inert])").waitFor();
    };
    const goto = async (route) => {
      await page.goto(base + "/#" + route);
      await page.reload();
      await page.locator("main").waitFor();
    };
    const fill = async (dict) => {
      for (const [k, v] of Object.entries(dict))
        await page.locator("[name=" + k + "]").fill(v);
    };
    const snap = async (label) => {
      for (const [w, h] of [
        [390, 844],
        [1300, 850],
      ]) {
        await page.setViewportSize({ width: w, height: h });
        await page.mouse.move(0, 0);
        await page.waitForTimeout(150);
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          label + w,
        );
        assert.equal(await page.locator(".err").count(), 0, label);
        await page.screenshot({
          path: join(result, label + "-" + w + ".png"),
          fullPage: true,
          animations: "disabled",
        });
      }
    };
    await http("state");
    await http(name === "admin" ? "login" : "register", {
      name,
      password: secret,
    });
    return { page, http, text, goto, fill, snap, state: () => http("state") };
  }
  const boss = await open("admin"),
    a = await open("样例用户"),
    b = await open("其他用户");
  await boss.goto("issues");
  await boss.page.locator("summary").click();
  await boss.fill({
    name: "满 500 减 50",
    threshold: "500",
    value: "50",
    quota: "2",
    expires: "2035-12-31T23:59",
  });
  await boss.page.locator("form button").click();
  await boss.page.getByText("停止发放").waitFor();
  await boss.snap("issue");
  await boss.page.locator("[name=kind]").selectOption("rate");
  await boss.fill({
    name: "全场八折",
    threshold: "0",
    value: "8",
    quota: "1",
    expires: "2035-12-31T23:59",
  });
  await boss.page.locator("form button").click();
  await boss.page.getByText("全场八折").waitFor();
  assert.equal(await boss.page.locator("[name=kind]").inputValue(), "fixed");
  await a.goto("coupons");
  await a.text("立即领取");
  await a.text("立即领取");
  await a.snap("wallet");
  await a.http("claim", { id: 1 }, 409);
  await b.http("claim", { id: 2 }, 409);
  await b.http("coupon", { id: 2, active: 0 }, 403);
  const address = {
    recipient: "样例用户",
    phone: "13800000000",
    location: "测试路一号",
  };
  const addressId = (await a.http("address", address)).id;
  await a.http("cart", { id: 1, delta: 1 });
  const item = { id: 1, qty: 1, price: 69900 };
  const body = {
    addressId,
    address,
    items: [item],
    couponId: 2,
    discount: 13980,
    key: crypto.randomUUID(),
  };
  await a.http("order", { ...body, discount: 1 }, 409);
  const canceled = (await a.http("order", body)).number;
  await a.http("pay", { number: canceled });
  await a.http("cancel", { number: canceled });
  await a.http("cancel", { number: canceled });
  assert.equal((await a.state()).products[0].stock, 30);
  assert.equal((await a.state()).coupons.find((c) => c.id === 2).used, 0);
  console.log("PASS coupon quotas, rate discount, cancel and inventory");
  await a.http("cart", { id: 1, delta: 1 });
  await a.goto("checkout");
  await a.page.getByLabel("选择优惠券").selectOption("1");
  await a.snap("checkout");
  await a.text("提交订单");
  await a.page.getByRole("heading", { name: "待支付" }).waitFor();
  const current = (await a.state()).orders[0];
  const number = current.number;
  assert.equal(current.total, 64900);
  assert.equal((await a.state()).coupons.find((c) => c.id === 1).reserved, 1);
  await b.http("pay", { number }, 404);
  await boss.http(
    "ship",
    { number, carrier: "示例快递", tracking: "TEST001" },
    409,
  );
  await a.page.locator("dialog[open] .paycode").waitFor();
  await a.page.keyboard.press("Escape");
  await a.text("查看付款码");
  await a.page.locator("dialog[open] .paycode").waitFor();
  await a.text("查询支付结果");
  const notify = async (amount, badsign = false) => {
    const params = {
      app_id: "testapp",
      seller_id: "testseller",
      trade_no: "TEST001",
      out_trade_no: number,
      total_amount: amount,
      trade_status: "TRADE_SUCCESS",
    };
    const str = Object.keys(params)
      .sort()
      .map((k) => k + "=" + params[k])
      .join("&");
    const signature = sign(
      "sha256",
      Buffer.from(str),
      keys.privateKey,
    ).toString("base64");
    const res = await a.page.request.post(base + "/api/alipay/notify", {
      form: { ...params, sign_type: "RSA2", sign: badsign ? "bad" : signature },
    });
    return res.status();
  };
  assert.equal(await notify("649.00", true), 400);
  assert.equal(await notify("699.00"), 400);
  assert.equal((await a.state()).orders[0].status, "待支付");
  assert.equal(await notify("649.00"), 200);
  assert.equal(await notify("649.00"), 200);
  assert.equal((await a.state()).sales[0].sold, 1);
  assert.equal((await a.state()).coupons.find((c) => c.id === 1).reserved, 0);
  await a.http("cancel", { number }, 409);
  console.log(
    "PASS simulated SDK and RSA2 signed callbacks, total, duplicate, paid sales",
  );
  await boss.goto("admin");
  await boss.snap("dashboard");
  await boss.goto("order/" + number);
  await boss.fill({ carrier: "示例快递", tracking: "TEST001" });
  await boss.text("确认发货");
  await a.http("progress", { number, stage: "已签收", note: "测试" }, 403);
  await a.http("review", { number, pid: 1, body: "未签收", stars: 5 }, 403);
  for (const [stage, note] of [
    ["运输中", "包裹到达上海转运中心"],
    ["派送中", "包裹已交给配送员"],
    ["已签收", "收件人已签收"],
  ]) {
    await boss.page.locator("[name=stage]").selectOption(stage);
    await boss.fill({ note });
    await boss.text("更新物流");
  }
  await boss.http("progress", { number, stage: "运输中", note: "回退" }, 409);
  await b.http("receive", { number }, 404);
  await a.goto("order/" + number);
  await a.snap("logistics");
  await a.text("确认收货");
  await a.fill({ body: "成像清晰，机身小巧，携带很方便。" });
  await a.text("提交评价");
  await a.page.getByText("已评价").waitFor();
  await a.http("review", { number, pid: 1, body: "重复", stars: 5 }, 409);
  await a.goto("item/1");
  await a.snap("review");
  await boss.goto("moderate");
  await boss.text("隐藏");
  assert.equal((await a.state()).reviews.length, 0);
  await boss.text("恢复");
  assert.equal((await a.state()).reviews.length, 1);
  await a.goto("home");
  await a.snap("store");
  assert.equal(
    await a.page.locator(".suggestions a").first().getAttribute("href"),
    "#item/9",
  );
  assert.equal(
    await a.page.locator('.suggestions a[href="#item/1"]').count(),
    0,
  );
  await b.goto("item/2");
  await b.goto("home");
  await b.page.locator(".suggestions h2").getByText("猜你喜欢").waitFor();
  assert.equal(
    await b.page.locator(".suggestions a").first().getAttribute("href"),
    "#item/11",
  );
  await b.http("logout", {});
  await b.http("state");
  await b.http("register", { name: "独立用户", password: secret });
  await b.goto("home");
  await b.page.locator(".suggestions h2").getByText("更多好物").waitFor();
  console.log("PASS purchase, browsing and account separation in suggestions");
  await a.page.getByLabel("最低价").fill("500");
  await a.page.getByLabel("最高价").fill("700");
  await a.page.getByLabel("最低销量").fill("1");
  await a.page.getByLabel("商品排序").selectOption("销量优先");
  assert.equal(await a.page.locator("article").count(), 1);
  await a.page.locator("input[type=search]").fill("相机");
  await a.text("数码影音");
  await a.snap("filters");
  assert.equal(await a.page.locator("article").count(), 1);
  assert.deepEqual(issues, []);
  console.log(
    "PASS manual shipment, tracking, receipt, review, moderation, filters and responsive UI",
  );
} finally {
  await browser?.close();
  child.kill();
}
