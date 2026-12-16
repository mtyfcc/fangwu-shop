import { AlipaySdk } from "alipay-sdk";
import { createPrivateKey, createPublicKey } from "node:crypto";
import QRCode from "qrcode";
import { existsSync } from "node:fs";
import { one, run, all, transaction } from "./storage.mjs";
import { join } from "node:path";
const config = join(process.env.SHOP_DATA || "data", "alipay.env");
if (existsSync(config)) process.loadEnvFile(config);
const env = process.env;
const appId = env.ALIPAY_APP_ID,
  seller = env.ALIPAY_SELLER_ID;
const configured = Boolean(
  appId && seller && env.ALIPAY_PRIVATE_KEY && env.ALIPAY_PUBLIC_KEY,
);
let client;
function sdk() {
  if (!configured) throw new Error("unconfigured");
  return (client ??= new AlipaySdk({
    appId,
    privateKey: env.ALIPAY_PRIVATE_KEY.trim().replaceAll("\\n", "\n"),
    alipayPublicKey: env.ALIPAY_PUBLIC_KEY.trim().replaceAll("\\n", "\n"),
    signType: "RSA2",
    keyType: env.ALIPAY_KEY_TYPE === "PKCS1" ? "PKCS1" : "PKCS8",
    gateway: "https://openapi-sandbox.dl.alipaydev.com/gateway.do",
    camelcase: false,
    timeout: 10000,
  }));
}
function validConfig() {
  if (!configured) return false;
  try {
    const { privateKey, alipayPublicKey } = sdk().config;
    return (
      createPrivateKey(privateKey).asymmetricKeyType === "rsa" &&
      createPublicKey(alipayPublicKey).asymmetricKeyType === "rsa" &&
      (!env.ALIPAY_NOTIFY_URL ||
        new URL(env.ALIPAY_NOTIFY_URL).protocol === "https:")
    );
  } catch {
    return false;
  }
}
const ready = validConfig();
export const sandboxReady = ready;
const windowMs = 16 * 60_000;
function ensure(ok, message = "支付信息不匹配", status = 409) {
  if (!ok) throw Object.assign(new Error(message), { publicStatus: status });
}
function owned(uid, number) {
  const o = one("select * from orders where uid=? and number=?", uid, number);
  ensure(o, "订单不存在", 404);
  return o;
}
function cents(value) {
  const str = String(value);
  if (!/^\d+(\.\d{1,2})?$/.test(str)) return -1;
  const [yuan, jiao = ""] = str.split(".");
  return Number(yuan) * 100 + Number(jiao.padEnd(2, "0"));
}
function credit(data) {
  const order = one("select * from orders where number=?", data.out_trade_no);
  ensure(
    order &&
      order.started &&
      order.total > 0 &&
      typeof data.trade_no === "string" &&
      data.trade_no.length > 0 &&
      order.total === cents(data.total_amount),
  );
  ensure(["TRADE_SUCCESS", "TRADE_FINISHED"].includes(data.trade_status));
  if (order.trade) {
    ensure(order.trade === data.trade_no);
    return;
  }
  ensure(order.status === "待支付");
  run(
    "update orders set status='待发货',trade=?,paid=? where number=?",
    data.trade_no,
    Date.now(),
    order.number,
  );
}
function release(number) {
  const o = one("select status from orders where number=?", number);
  if (o.status === "已取消") return;
  ensure(o.status === "待支付", "已付款，无法取消");
  for (const line of all("select pid,qty from lines where number=?", number)) {
    ensure(
      run(
        "update products set stock=stock+?,version=version+1 where id=? and stock<=999999-?",
        line.qty,
        line.pid,
        line.qty,
      ).changes,
      "库存已达上限，请联系商家",
    );
  }
  run("update wallet set usedBy=null where usedBy=?", number);
  run("update orders set status='已取消' where number=?", number);
}
async function call(method, number, extra = {}) {
  try {
    const params = { bizContent: { out_trade_no: number, ...extra } };
    if (method === "precreate" && env.ALIPAY_NOTIFY_URL)
      params.notifyUrl = env.ALIPAY_NOTIFY_URL;
    const data = await sdk().exec("alipay.trade." + method, params, {
      validateSign: true,
    });
    if (
      method === "query" &&
      data.code === "40004" &&
      data.sub_code === "ACQ.TRADE_NOT_EXIST" &&
      (!data.out_trade_no || data.out_trade_no === number)
    )
      return { missing: true };
    if (
      method === "precreate" &&
      ["40001", "40002", "40004", "40006"].includes(data.code)
    )
      return { rejected: true };
    ensure(
      data.code === "10000" && data.out_trade_no === number,
      "支付宝沙箱未确认交易，请稍后重试",
      502,
    );
    return data;
  } catch (e) {
    if (e.publicStatus) throw e;
    ensure(false, "支付宝沙箱连接或验签失败，请核对配置后重试", 502);
  }
}
// Share concurrent checks for the same buyer and order across tabs.
const queries = new Map();
export async function payment(action, uid, number) {
  if (action !== "sync") return processPayment(action, uid, number);
  const key = uid + ":" + number;
  if (!queries.has(key)) {
    queries.set(
      key,
      processPayment(action, uid, number).finally(() => queries.delete(key)),
    );
  }
  return queries.get(key);
}
async function processPayment(action, uid, number) {
  const o = transaction(() => {
    const row = owned(uid, number);
    if (row.status === "已取消" && action === "cancel") return null;
    ensure(row.status === "待支付", "订单状态已变化，请刷新");
    if (action === "cancel" && !row.started) {
      release(number);
      return null;
    }
    ensure(ready, "商家尚未配置支付宝沙箱", 503);
    if (action === "pay") {
      ensure(row.total > 0, "无需支付");
      const now = Date.now();
      ensure(
        !row.payUntil || now >= row.payUntil - windowMs + 15000,
        "付款码正在生成，请稍后重试",
      );
      row.attempt = now + windowMs;
      run(
        "update orders set started=1,payUntil=? where number=?",
        row.attempt,
        number,
      );
    } else ensure(row.started, "请先发起支付宝支付");
    return row;
  });
  if (!o) return {};
  if (action === "pay") {
    const pre = await call("precreate", number, {
      subject: "方物商店 " + number,
      total_amount: (o.total / 100).toFixed(2),
      timeout_express: "15m",
      qr_code_timeout_express: "15m",
      seller_id: seller,
    });
    if (pre.rejected) {
      // A previous QR may still be payable even when its replacement was refused.
      transaction(() =>
        run(
          "update orders set started=?,payUntil=? where number=? and status='待支付' and payUntil=?",
          o.started,
          o.payUntil,
          number,
          o.attempt,
        ),
      );
      ensure(false, "支付宝沙箱拒绝生成付款码，请核对应用配置与权限", 502);
    }
    const current = owned(uid, number);
    ensure(
      current.status === "待支付" && current.payUntil === o.attempt,
      "订单状态已变化，请刷新",
    );
    ensure(typeof pre.qr_code === "string", "未返回支付二维码", 502);
    return {
      qr: await QRCode.toDataURL(pre.qr_code, { width: 260, margin: 2 }),
    };
  }
  const data = await call("query", number);
  if (data.missing) {
    if (action !== "cancel") return { pending: true };
    ensure(
      o.payUntil && Date.now() >= o.payUntil,
      "暂未查到交易，请在 " +
        new Date(o.payUntil).toLocaleString("zh-CN", { hour12: false }) +
        " 后重试取消",
    );
    transaction(() => {
      ensure(
        owned(uid, number).payUntil === o.payUntil,
        "付款码已更新，请重新查询",
      );
      release(number);
    });
    return { closed: true };
  }
  if (["TRADE_SUCCESS", "TRADE_FINISHED"].includes(data.trade_status)) {
    transaction(() => credit(data));
    return { paid: true };
  }
  if (data.trade_status === "TRADE_CLOSED") {
    transaction(() => release(number));
    return { closed: true };
  }
  if (action === "cancel") {
    ensure(
      data.trade_status === "WAIT_BUYER_PAY",
      "交易状态未确认，暂不可取消",
    );
    await call("close", number);
    transaction(() => release(number));
    return { closed: true };
  }
  return { pending: true };
}
export function notify(req, res) {
  const b = req.body;
  try {
    ensure(
      ready &&
        b.sign_type === "RSA2" &&
        b.app_id === appId &&
        b.seller_id === seller &&
        sdk().checkNotifySignV2(b),
    );
    transaction(() => {
      if (b.trade_status === "TRADE_CLOSED") {
        const row = one("select * from orders where number=?", b.out_trade_no);
        ensure(
          row?.started && row.total === cents(b.total_amount) && !row.paid,
        );
        release(row.number);
      } else credit(b);
    });
    res.type("text").send("success");
  } catch {
    res.status(400).type("text").send("failure");
  }
}
