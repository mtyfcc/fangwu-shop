import { DatabaseSync } from "node:sqlite";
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
    FW_AUTO_TEST: "yes",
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
const result = process.argv[2] || "../../work/auto-payment";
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
    page.setDefaultTimeout(10000);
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
          fullPage: !(await page.locator("dialog[open]").count()),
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

  const a = await open("查单测试");
  const p = a.page;
  const db = new DatabaseSync(join(dir, "shop.sqlite"));
  const address = {
    recipient: "样例买家",
    phone: "13800000000",
    location: "示例路一号",
  };
  const addressId = (await a.http("address", address)).id;
  let requests = 0;
  p.on("request", (r) => {
    if (r.url().endsWith("/api/sync")) requests++;
  });
  async function place(id, price) {
    await a.http("cart", { id, delta: 1 });
    const order = await a.http("order", {
      addressId,
      address,
      items: [{ id, price, qty: 1 }],
      key: crypto.randomUUID(),
    });
    await a.goto("order/" + order.number);
    await a.text("获取付款码");
    await p.locator(".paycode").waitFor();
    return order;
  }
  const first = await place(1, 69900);
  await a.snap("waiting");
  await p.getByText(/稍后将自动重试/).waitFor();
  assert.equal(requests, 1);
  await a.snap("retry");
  await p.getByText(/支付成功/).waitFor({ timeout: 18000 });
  assert.equal(requests, 3);
  assert.equal(await p.locator(".paycode").count(), 0);
  await a.snap("success");
  await p.waitForTimeout(4200);
  assert.equal(requests, 3);
  assert.equal((await a.state()).sales[0].sold, 1);
  console.log(
    "PASS busy, automatic backoff, pending, paid, stop and QR cleanup",
  );
  const other = await place(2, 45900);
  await p.context().setOffline(true);
  await p.getByText(/稍后将自动重试/).waitFor();
  await p.context().setOffline(false);
  await p.getByText(/正在自动查询/).waitFor();
  const previous = requests;
  await p.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      value: true,
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await p.waitForTimeout(4500);
  assert.equal(previous, requests);
  await p.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await p
    .waitForResponse((r) => r.url().endsWith("/api/sync"), { timeout: 1800 })
    .catch(() => assert.equal(requests, previous + 1));
  await a.text("查询支付结果");
  assert.equal(requests, previous + 2);
  console.log("PASS offline/online, background pause, resume, manual query");
  db.prepare("update orders set payUntil=? where number=?").run(
    Date.now() - 50,
    other.number,
  );
  await p.reload();
  await p.getByText(/自动查询已结束/).waitFor();
  await a.snap("expired");
  await a.text("重新获取付款码");
  await p.locator(".paycode").waitFor();
  await p.getByRole("button", { name: "关闭", exact: true }).click();
  await a.text("取消订单");
  await p.getByRole("heading", { name: "已取消" }).waitFor();
  const last = requests;
  await p.waitForTimeout(4200);
  assert.equal(last, requests);
  assert.equal((await a.state()).products[1].stock, 30);
  await a.snap("cancelled");
  console.log(
    "PASS expiry, reissue, cancellation stops automatic checks and restores stock",
  );
  const third = await place(3, 12900);
  const prev = requests;
  await p.keyboard.press("Escape");
  await a.text("查看订单列表");
  await p.waitForTimeout(3500);
  assert.equal(requests, prev);
  await a.goto("order/" + third.number);
  await a.http("cancel", third);
  await p.getByRole("heading", { name: "已取消" }).waitFor();
  assert.deepEqual(issues, []);
  console.log("PASS navigation cleanup and concurrent cancellation");
  db.close();
} finally {
  await browser?.close();
  child.kill();
}
