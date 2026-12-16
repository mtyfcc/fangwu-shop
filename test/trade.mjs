import test from "node:test";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("隔离库双进程竞争、回滚、快照和权限", { timeout: 20000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "shop-test-"));
  async function start() {
    const child = fork("server/app.mjs", [], {
      env: {
        ...process.env,
        PORT: 0,
        SHOP_DATA: dir,
        SHOP_ADMIN_PASSWORD: "testing123",
      },
    });
    t.after(() => child.kill());
    const [port] = await once(child, "message");
    return "http://127.0.0.1:" + port + "/api/";
  }
  const urls = [await start(), await start()];
  const db = new DatabaseSync(dir + "/shop.sqlite");
  t.after(() => db.close());
  const first = (sql) => db.prepare(sql).get();
  function client(url) {
    let cookie = "";
    return async (path = "state", body, status = 200) => {
      const r = await fetch(url + path, {
        headers: { cookie, "content-type": "application/json" },
        method: body ? "POST" : "GET",
        body: JSON.stringify(body),
      });
      cookie = r.headers.get("set-cookie")?.split(";")[0] || cookie;
      const data = await r.json();
      if (status)
        assert.equal(r.status, status, JSON.stringify(data).slice(0, 80));
      if (!r.ok) assert.ok(data.error);
      return { ...data, code: r.status };
    };
  }
  const admin = client(urls[0]);
  await admin();
  await admin("login", { name: "admin", password: "testing123" });
  const p = (await admin()).products[0];
  for (const invalid of [{ price: -1 }, { stock: -1 }, { stock: 0.5 }])
    await admin("product", { ...p, ...invalid }, 400);
  await admin("product", { ...p, stock: 1 });
  const users = urls.map(client);
  const addr = {
    recipient: "测试",
    phone: "13800000000",
    location: "示例路一号",
  };
  const orders = [];
  for (const [i, user] of users.entries()) {
    await user();
    for (const qty of [0, -1, 0.5, "3"])
      await user("cart", { id: 1, qty }, 400);
    await user("cart", { id: 1, qty: 1 });
    await user("register", { name: "buyer" + i, password: "testing123" });
    await user("product", p, 403);
    const { id } = await user("address", addr);
    orders.push({
      addressId: id,
      address: addr,
      key: crypto.randomUUID(),
      items: [{ id: 1, qty: 1, price: p.price }],
    });
  }
  await users[0](
    "order",
    { ...orders[0], addressId: orders[1].addressId },
    404,
  );
  await users[0](
    "order",
    { ...orders[0], items: [{ id: 1, qty: 1, price: 0 }] },
    409,
  );
  db.exec(
    "CREATE TRIGGER fail BEFORE INSERT ON lines BEGIN SELECT RAISE(ABORT,'simulated');END;",
  );
  await users[0]("order", orders[0], 500);
  assert.equal(first("select stock from products where id=1").stock, 1);
  assert.equal(first("select count(*) n from orders").n, 0);
  db.exec("DROP TRIGGER fail");
  const compete = async (pair, requests) => {
    db.exec("BEGIN IMMEDIATE");
    let complete = 0;
    const responses = pair.map((user, i) =>
      user("order", requests[i], 0).then((v) => {
        complete++;
        return v;
      }),
    );
    await new Promise((r) => setTimeout(r, 170));
    db.exec("COMMIT");
    assert.equal(complete, 0);
    return Promise.all(responses);
  };
  const result = await compete(users, orders);
  assert.deepEqual(result.map((r) => r.code).sort(), [200, 409]);
  const i = result.findIndex((r) => r.code === 200);
  const chosen = users[i];
  const again = await Promise.all([
    chosen("order", orders[i]),
    chosen("order", orders[i]),
  ]);

  assert.ok(again.every((r) => r.number === result[i].number));
  const other = await users[1 - i]();
  assert.equal(other.cart.length, 1);
  assert.equal(other.orders.length, 0);
  assert.equal(other.products[0].stock, 0);
  await admin("product", p, 409);
  await admin("product", { ...other.products[0], price: 1 });
  await chosen("address", {
    ...addr,
    id: orders[i].addressId,
    location: "改后地址",
  });
  const state = await chosen();
  assert.equal(state.cart.length, 0);
  assert.equal(state.orders.length, 1);
  assert.equal(state.orders[0].address.location, addr.location);
  assert.equal(state.orders[0].items[0].price, p.price);
  assert.equal(state.orders[0].status, "待支付");
  assert.equal((await admin()).orders.length, 1);
  // Retry the original payload after address and price changes.
  const original = orders[i];
  assert.equal((await chosen("order", original)).number, result[i].number);
  for (const patch of [
    { addressId: orders[1 - i].addressId },
    { address: { ...addr, phone: "13900000000" } },
    { items: [{ ...original.items[0], qty: 2 }] },
    { items: [{ ...original.items[0], price: 1 }] },
    { items: [] },
  ])
    await chosen("order", { ...original, ...patch }, 409);
  assert.equal(first("select count(*) n from orders").n, 1);
  const otherSession = client(urls[1 - i]);
  await otherSession();
  await otherSession("login", { name: "buyer" + i, password: "testing123" });
  await chosen("cart", { id: 2, qty: 2 });
  await Promise.all([
    chosen("cart", { id: 2, delta: 1 }),
    otherSession("cart", { id: 2, delta: 1 }),
  ]);
  assert.equal((await chosen()).cart[0].qty, 4);
  await otherSession("cart", { id: 2, expectedQty: 2, qty: 3 }, 409);
  await otherSession("cart", { id: 2, qty: 3 }, 409);
  await otherSession("cart", { id: 2, expectedQty: 2, remove: true }, 409);
  for (const delta of [0, 0.5, "1", null])
    await chosen("cart", { id: 2, delta }, 400);
  const secondProduct = (await admin()).products[1];
  await admin("product", { ...secondProduct, stock: 2 });
  await chosen("cart", { id: 2, delta: -1 });
  await chosen("cart", { id: 2, delta: 1 }, 409);
  const request = {
    key: crypto.randomUUID(),
    addressId: original.addressId,
    address: { ...addr, location: "改后地址" },
    items: [{ id: 2, qty: 3, price: secondProduct.price }],
  };
  await chosen("order", request, 409);
  assert.equal((await chosen()).cart[0].qty, 3);
  await chosen("cart", { id: 2, delta: -1 });
  request.items[0].qty = 2;
  await otherSession("address", {
    ...addr,
    id: request.addressId,
    recipient: "新收件人",
  });
  await chosen("order", request, 409);
  await chosen("order", { ...request, address: undefined }, 409);
  assert.equal((await chosen()).products[1].stock, 2);
  assert.equal((await chosen()).cart[0].qty, 2);
  request.address = (await chosen()).addresses[0];
  const repeat = await compete([chosen, otherSession], [request, request]);
  assert.deepEqual(
    repeat.map((r) => r.code),
    [200, 200],
  );
  assert.equal(repeat[0].number, repeat[1].number);
  assert.equal((await chosen()).products[1].stock, 0);
  assert.equal(first("select count(*) n from orders").n, 2);
});
