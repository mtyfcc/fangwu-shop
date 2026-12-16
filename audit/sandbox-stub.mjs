// Imported only by the isolated integration test process.
import { AlipaySdk } from "alipay-sdk";
import assert from "node:assert/strict";
assert.ok(process.env.SHOP_DATA?.includes("fw-extension-"));
const created = new Map();
const checks = new Map();
AlipaySdk.prototype.exec = async function (method, params, options) {
  assert.equal(options.validateSign, true);
  assert.equal(
    this.config.gateway,
    "https://openapi-sandbox.dl.alipaydev.com/gateway.do",
  );
  const n = params.bizContent.out_trade_no;
  if (method === "alipay.trade.precreate")
    created.set(n, params.bizContent.total_amount);
  if (method === "alipay.trade.query" && process.env.FW_AUTO_TEST === "yes") {
    const count = (checks.get(n) || 0) + 1;
    checks.set(n, count);
    if (created.get(n) === "699.00") {
      if (count === 1)
        return { code: "20000", sub_code: "aop.ACQ.SYSTEM_ERROR" };
      if (count >= 3)
        return {
          code: "10000",
          out_trade_no: n,
          trade_no: "auto" + n,
          total_amount: created.get(n),
          trade_status: "TRADE_SUCCESS",
        };
    }
  }
  return {
    code: "10000",
    out_trade_no: n,
    qr_code: "https://example.invalid/" + n,
    trade_status: "WAIT_BUYER_PAY",
    total_amount: created.get(n),
  };
};
