import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fork } from "node:child_process";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { generateKeyPairSync } from "node:crypto";
import { AlipaySdk } from "alipay-sdk";
test("未配置和错误密钥均不发起支付，过期拒用、退券、全额抵扣", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "fw-offline-"));
  const password = crypto.randomUUID();
  const start = async (invalid) => {
    const env = {
      ...process.env,
      PORT: 0,
      SHOP_DATA: dir,
      SHOP_ADMIN_PASSWORD: password,
    };
    for (const k in env) if (k.startsWith("ALIPAY_")) delete env[k];
    if (invalid)
      Object.assign(env, {
        ALIPAY_APP_ID: "test",
        ALIPAY_SELLER_ID: "test",
        ALIPAY_PRIVATE_KEY: "invalid",
        ALIPAY_PUBLIC_KEY: "invalid",
      });
    const app = fork("server/app.mjs", [], { env });
    t.after(() => app.kill());
    const [port] = await once(app, "message");
    return "http://127.0.0.1:" + port + "/api/";
  };
  const base = await start(false),
    invalid = await start(true);
  const db = new DatabaseSync(join(dir, "shop.sqlite"));
  t.after(() => db.close());
  let cookie = "";
  const api = async (path, body, status = 200, origin = base) => {
    const r = await fetch(origin + path, {
      method: body ? "POST" : "GET",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    cookie = r.headers.get("set-cookie")?.split(";")[0] || cookie;
    const v = await r.json();
    assert.equal(r.status, status, JSON.stringify(v).slice(0, 80));
    return v;
  };
  assert.equal((await api("state")).sandboxReady, false);
  await api("login", { name: "admin", password });
  for (const value of [1000, 69900])
    await api("coupon", {
      kind: "fixed",
      name: "样例",
      value,
      threshold: 0,
      quota: 10,
      expires: Date.now() + 86400000,
    });
  await api("logout", {});
  await api("state");
  await api("register", { name: "演示买家", password });
  for (const id of [1, 2]) await api("claim", { id });
  const address = {
    recipient: "买家",
    phone: "13800000000",
    location: "演示路一号",
  };
  const addressId = (await api("address", address)).id;
  await api("cart", { id: 1, delta: 1 });
  const body = {
    address,
    addressId,
    items: [{ id: 1, qty: 1, price: 69900 }],
    couponId: 1,
    discount: 1000,
    key: crypto.randomUUID(),
  };
  const order = await api("order", body);
  for (const origin of [base, invalid]) await api("pay", order, 503, origin);
  assert.equal((await api("state")).orders[0].started, 0);
  await api("cancel", order);
  await api("cancel", order);
  const state = await api("state");
  assert.equal(state.products[0].stock, 30);
  assert.equal(state.coupons.find((c) => c.id === 1).used, 0);
  db.exec("UPDATE coupons SET expires=1 WHERE id=1");
  await api("cart", { id: 1, delta: 1 });
  await api("order", { ...body, key: crypto.randomUUID() }, 409);
  assert.equal((await api("state")).cart[0].qty, 1);
  const free = await api("order", {
    ...body,
    couponId: 2,
    discount: 69900,
    key: crypto.randomUUID(),
  });
  const o = (await api("state")).orders.find((o) => o.number === free.number);
  assert.equal(o.total, 0);
  assert.ok(o.paid);
  assert.equal(o.status, "待发货");
  await api("pay", free, 409);
});
test("验签返回拒绝、超时、查无交易、保护期与查单入账", async (t) => {
  const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
  Object.assign(process.env, {
    SHOP_DATA: mkdtempSync(join(tmpdir(), "fw-checkpay-")),
    SHOP_ADMIN_PASSWORD: crypto.randomUUID(),
    ALIPAY_APP_ID: "testapp",
    ALIPAY_SELLER_ID: "testseller",
    ALIPAY_NOTIFY_URL: "",
    ALIPAY_KEY_TYPE: "PKCS8",
    ALIPAY_PRIVATE_KEY: keys.privateKey.export({
      format: "pem",
      type: "pkcs8",
    }),
    ALIPAY_PUBLIC_KEY: keys.publicKey.export({ format: "pem", type: "spki" }),
  });
  const { payment } = await import("../server/payments.mjs");
  const { db, one, run } = await import("../server/storage.mjs");
  t.after(() => db.close());
  let mode = "reject";
  t.mock.method(AlipaySdk.prototype, "exec", async (method, params, opts) => {
    assert.equal(opts.validateSign, true);
    if (mode === "reject") return { code: "40002" };
    if (mode === "timeout") throw new Error("timeout");
    if (mode === "missing")
      return { code: "40004", sub_code: "ACQ.TRADE_NOT_EXIST" };
    return {
      code: "10000",
      out_trade_no: params.bizContent.out_trade_no,
      trade_no: "test123",
      total_amount: "1.00",
      trade_status: "TRADE_SUCCESS",
    };
  });
  for (const number of ["a", "b", "c"])
    run(
      "insert into orders(number,uid,request,created,status,address,total)values(?,1,?,1,'待支付','{}',100)",
      number,
      number,
    );
  const state = (n) => one("select * from orders where number=?", n);
  await assert.rejects(payment("pay", 1, "a"), /拒绝/);
  assert.equal(state("a").started, 0);
  await payment("cancel", 1, "a");
  assert.equal(state("a").status, "已取消");
  mode = "timeout";
  for (const n of ["b", "c"])
    await assert.rejects(payment("pay", 1, n), /连接或验签失败/);
  await assert.rejects(payment("pay", 1, "b"), /正在生成/);
  mode = "missing";
  await assert.rejects(payment("cancel", 1, "b"), /暂未查到/);
  assert.equal(state("b").status, "待支付");
  run("update orders set payUntil=1 where number='b'");
  await payment("cancel", 1, "b");
  assert.equal(state("b").status, "已取消");
  mode = "paid";
  assert.equal((await payment("cancel", 1, "c")).paid, true);
  assert.equal(state("c").status, "待发货");
});
