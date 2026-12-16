import { chromium } from "playwright";
import { fork } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import assert from "node:assert/strict";

const child = fork("server/app.mjs", [], {
  env: {
    ...process.env,
    PORT: 0,
    SHOP_DATA: mkdtempSync(join(tmpdir(), "checkout-")),
    SHOP_ADMIN_PASSWORD: crypto.randomUUID(),
  },
});
let browser;
try {
  const [port] = await once(child, "message");
  const origin = "http://127.0.0.1:" + port;
  browser = await chromium.launch();
  const ctx = await browser.newContext();
  ctx.setDefaultTimeout(6000);
  const state = async () =>
    (await ctx.request.get(origin + "/api/state")).json();
  const post = async (path, body) => {
    const r = await ctx.request.post(origin + "/api/" + path, { data: body });
    assert.ok(r.ok(), path);
    return r.json();
  };
  await state();
  await post("register", { name: "验收账号", password: crypto.randomUUID() });
  await post("cart", { id: 1, delta: 2 });
  await post("address", {
    recipient: "测试",
    phone: "13800000000",
    location: "原测试地址一号",
  });
  const a = await ctx.newPage(),
    b = await ctx.newPage();
  for (const tab of [a, b]) {
    await tab.goto(origin + "/#cart");
    await tab.locator(".step").filter({ hasText: "2" }).waitFor();
  }
  await Promise.all(
    [a, b].map(async (tab) => {
      const updated = tab.waitForResponse(
        (r) => r.url() === origin + "/api/state",
      );
      await tab.getByRole("button", { name: "增加数量" }).click();
      await updated;
    }),
  );
  assert.equal((await state()).cart[0].qty, 4);
  console.log("PASS two browser tabs added one each");
  await a.reload();
  await a.getByText("去结算").click();
  await a.getByText("原测试地址一号").waitFor();
  await b.goto(origin + "/#addresses");
  await b.getByTitle("编辑地址").click();
  await b.locator("[name=location]").fill("另一测试地址二号");
  await b.getByText("保存地址").click();
  await b.getByText("另一测试地址二号").waitFor();
  const send = () => a.getByRole("button", { name: "提交订单" }).click();
  const stock = (await state()).products[0].stock;
  await send();
  await a.getByRole("alert").filter({ hasText: "收货信息已变更" }).waitFor();
  await a.getByText("另一测试地址二号").waitFor();
  const blocked = await state();
  assert.equal(blocked.cart[0].qty, 4);
  assert.equal(blocked.orders.length, 0);
  assert.equal(blocked.products[0].stock, stock);
  console.log("PASS stale checkout blocked, updated address displayed");
  const keys = [];
  a.on("request", (r) => {
    if (r.url() === origin + "/api/order") keys.push(r.postDataJSON().key);
  });
  await a.route("**/api/state", (route) => route.abort(), { times: 1 });
  await send();
  await a.getByText("待支付").waitFor();
  let snapshot = await state();
  assert.equal(snapshot.orders.length, 1);
  assert.equal(snapshot.orders[0].address.location, "另一测试地址二号");
  assert.ok(a.url().endsWith(snapshot.orders[0].number));
  assert.equal(snapshot.products[0].stock, stock - 4);
  console.log("PASS committed order survives failed state refresh");
  await post("cart", { id: 1, delta: 4 });
  await a.goto(origin + "/#checkout");
  await a.reload();
  await a.getByText("提交订单").waitFor();
  await a.route(
    "**/api/order",
    async (route) => {
      const committed = await route.fetch();
      assert.equal(committed.status(), 200);
      await route.abort();
    },
    { times: 1 },
  );
  await a.route("**/api/state", (route) => route.abort(), { times: 1 });
  await send();
  await a.getByRole("alert").waitFor();
  await send();
  await a.getByText("待支付").waitFor();
  snapshot = await state();
  assert.equal(snapshot.orders.length, 2);
  assert.equal(snapshot.products[0].stock, stock - 8);
  assert.notEqual(keys[0], keys[1]);
  assert.equal(keys[1], keys[2]);
  assert.ok(a.url().endsWith(snapshot.orders[0].number));
  console.log(
    "PASS lost order response and lost refresh, retry returned same number with no extra deduction",
  );
} finally {
  await browser?.close();
  child.kill();
}
