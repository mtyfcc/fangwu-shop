import { usePaymentStatus } from "./usePaymentStatus";
import { demoMode, asset } from "./mode";
import { Popup } from "./Popup";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Ticket,
  Star,
  Truck,
  Check,
  PackageCheck,
  RefreshCw,
  QrCode,
  Plus,
  Eye,
  EyeOff,
  Send,
  ChevronRight,
} from "lucide-react";
import type { State, Order, Product } from "./main";
import "./commerce.css";
export type Coupon = {
  id: number;
  name: string;
  kind: "fixed" | "rate";
  threshold: number;
  value: number;
  expires: number;
  quota: number;
  remaining: number;
  active: number;
  claimed: number;
  used: number;
  reserved: number;
};
export type Review = {
  id: number;
  pid: number;
  stars: number;
  body: string;
  created: number;
  visible: number;
};
export type Commerce = {
  coupons: Coupon[];
  reviews: Review[];
  sales: { pid: number; sold: number }[];
  sandboxReady: boolean;
};
export type Details = {
  events: { stage: string; note: string; created: number }[];
  mine: boolean;
  reviewed: number[];
  discount: number;
  paid: number | null;
  started: number;
  payUntil: number | null;
};
type SendFn = (
  path: string,
  body: object,
  next?: (r: any) => void,
) => Promise<void>;
type Props = { s: State; send: SendFn };
export const money = (n: number) =>
  "¥" +
  (n / 100).toLocaleString("zh-CN", { minimumFractionDigits: n % 100 ? 2 : 0 });
const terms = (c: Coupon) =>
  (c.threshold ? "满" + money(c.threshold) : "无门槛") +
  (c.kind === "fixed" ? " 减" + money(c.value) : " 享" + c.value / 10 + "折");
export const savings = (c: Coupon, total: number) =>
  c.kind === "fixed"
    ? Math.min(c.value, total)
    : total - Math.round((total * c.value) / 100);
const date = (ms: number) =>
  new Date(ms).toLocaleString("zh-CN", { hour12: false });
const data = (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  return Object.fromEntries(new FormData(event.currentTarget));
};
export function CouponPicker({
  coupons,
  total,
  chosen,
  pick,
}: {
  coupons: Coupon[];
  total: number;
  chosen?: Coupon;
  pick: (v: number) => void;
}) {
  return (
    <div className="vouchers">
      <label>
        优惠券
        <select
          aria-label="选择优惠券"
          value={chosen?.id || 0}
          onChange={(e) => pick(Number(e.target.value))}
        >
          <option value="0">不使用优惠券</option>
          {coupons.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · 省 {money(savings(c, total))}
            </option>
          ))}
        </select>
      </label>
      <a className="action" href="#coupons/checkout">
        <Ticket />
        领券中心
      </a>
      {chosen && <p>已优惠 {money(savings(chosen, total))}</p>}
    </div>
  );
}
export function Coupons({
  s,
  send,
  manage = false,
}: { manage?: boolean } & Props) {
  const [kind, setKind] = useState("fixed");
  return (
    <div className="commerce">
      {manage && (
        <details className="issue">
          <summary>发行优惠券</summary>
          <form
            className="tools"
            onSubmit={(e) => {
              const b = data(e),
                form = e.currentTarget;
              send(
                "coupon",
                {
                  ...b,
                  threshold: Math.round(Number(b.threshold) * 100),
                  value: Math.round(
                    Number(b.value) * (kind === "fixed" ? 100 : 10),
                  ),
                  quota: Number(b.quota),
                  expires: new Date(String(b.expires)).getTime(),
                },
                () => {
                  form.reset();
                  setKind("fixed");
                },
              );
            }}
          >
            <label>
              券名称
              <input name="name" required maxLength={40} />
            </label>
            <label>
              类型
              <select
                name="kind"
                value={kind}
                onChange={(e) => setKind(e.target.value)}
              >
                <option value="fixed">满减券</option>
                <option value="rate">折扣券</option>
              </select>
            </label>
            <label>
              门槛（元）
              <input
                name="threshold"
                required
                type="number"
                min="0"
                step=".01"
                defaultValue="0"
              />
            </label>
            <label>
              {kind === "fixed" ? "减免（元）" : "折扣（如 8.5 折）"}
              <input
                key={kind}
                name="value"
                required
                type="number"
                min={kind === "fixed" ? 0.01 : 0.1}
                max={kind === "fixed" ? 999999.99 : 9.9}
                step={kind === "fixed" ? ".01" : ".1"}
              />
            </label>
            <label>
              发行数量
              <input
                name="quota"
                required
                type="number"
                min="1"
                max="999999"
                defaultValue={100}
              />
            </label>
            <label>
              有效期至
              <input type="datetime-local" name="expires" required />
            </label>
            <button className="dark">
              <Plus />
              发行优惠券
            </button>
          </form>
        </details>
      )}
      {!s.coupons.length && <p>暂无优惠券</p>}
      {s.coupons.map((c) => {
        const expired = c.expires <= Date.now();
        const reason = c.used
          ? c.reserved
            ? "待支付占用"
            : "已使用"
          : expired
            ? "已过期"
            : c.claimed
              ? "已领取"
              : !c.remaining
                ? "已领完"
                : "";
        return (
          <div className="line" key={c.id}>
            <Ticket />
            <div className="grow">
              <b>{c.name}</b>
              <div>{terms(c)}</div>
              <small>
                有效期至 {date(c.expires)} · 剩余 {c.remaining} 张
              </small>
            </div>
            {manage ? (
              <button
                className="action"
                disabled={expired}
                onClick={() =>
                  send("coupon", { id: c.id, active: 1 - c.active })
                }
              >
                {expired ? "已过期" : c.active ? "停止发放" : "恢复发放"}
              </button>
            ) : (
              <button
                className="dark"
                disabled={!!reason}
                onClick={() => send("claim", { id: c.id })}
              >
                {reason || "立即领取"}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
export function Reviews({ s, send }: Props) {
  const list = s.reviews;
  return (
    <section className="commerce reviews">
      {!list.length && <p>暂无评价</p>}
      {list.map((r) => (
        <div className="line" key={r.id}>
          <div className="grow">
            <b>{s.products.find((p) => p.id === r.pid)?.title}</b>
            <small className="rating">
              <Star />
              {r.stars} 分 · {date(r.created)}
            </small>
            <div>{r.body}</div>
          </div>
          <button
            className="action"
            onClick={() =>
              send("moderate", { id: r.id, visible: 1 - r.visible })
            }
          >
            {r.visible ? (
              <>
                <EyeOff />
                隐藏
              </>
            ) : (
              <>
                <Eye />
                恢复
              </>
            )}
          </button>
        </div>
      ))}
    </section>
  );
}
export function OrderPanel({
  s,
  send,
  o,
  busy,
  update,
  autoOpen,
}: {
  autoOpen: boolean;
  o: Order;
  busy: boolean;
  update: (s: State) => void;
} & Props) {
  const [qr, setQR] = useState("");
  const [shown, show] = useState(false);
  const initial = useRef(autoOpen);
  const admin = s.user?.role === "admin";
  const number = o.number;
  const until =
    o.mine && o.status === "待支付" && o.started && s.sandboxReady
      ? o.payUntil || 0
      : 0;
  const { checking, problem, expired, stopped, check } = usePaymentStatus(
    number,
    until,
    busy,
    update,
  );
  function openPayment() {
    if (qr && !expired) {
      show(true);
      return;
    }
    send("pay", { number }, (r) => {
      setQR(r.qr);
      show(true);
    });
  }
  useEffect(() => {
    if (!initial.current || busy) return;
    initial.current = false;
    if (o.mine && o.status === "待支付" && s.sandboxReady && !o.started)
      openPayment();
  }, [busy]);
  const statusText = stopped
    ? "自动查询已结束。若已付款，请手动查询结果。"
    : problem
      ? "稍后将自动重试。"
      : "正在自动查询支付结果";
  const manual = (
    <button className="action" disabled={checking} onClick={check}>
      <RefreshCw />
      {checking ? "查询中…" : "查询支付结果"}
    </button>
  );
  const steps = ["运输中", "派送中", "已签收"];
  const last = o.events.at(-1)?.stage || "";
  return (
    <div className="commerce order-panel">
      {o.mine && o.status === "待发货" && !!o.paid && o.total > 0 && (
        <div className="payment-success" role="status">
          <Check />
          <div>
            <b>
              {demoMode ? "模拟付款完成" : "支付成功"} · {money(o.total)}
            </b>
            <div>商家正在备货，你可以在订单详情查看发货进度。</div>
          </div>
        </div>
      )}
      {o.mine && o.status === "待支付" && (
        <>
          {demoMode ? (
            <div className="tools">
              <button
                className="dark"
                onClick={() => send("simulate", { number })}
              >
                模拟付款 {money(o.total)}
              </button>
            </div>
          ) : s.sandboxReady ? (
            <div className="tools">
              <button className="dark" onClick={openPayment}>
                <QrCode />
                {qr && !expired
                  ? "查看付款码"
                  : o.started
                    ? "重新获取付款码"
                    : "获取付款码"}
              </button>
              {!!o.started && !shown && manual}
            </div>
          ) : (
            <p>支付宝沙箱未配置或配置无效，暂时无法付款。</p>
          )}
          {!!until && !shown && (
            <div className="payment-info" role="status">
              {expired && <b>付款码已过期</b>}
              <div>
                {problem}
                {statusText}
              </div>
            </div>
          )}
          {shown && qr && (
            <Popup
              label="支付宝扫码支付"
              styleName="pay-dialog"
              close={() => show(false)}
            >
              <div className="pay-total">订单金额 · 支付宝沙箱</div>
              <strong>{money(o.total)}</strong>
              {!expired ? (
                <>
                  <img
                    className="paycode"
                    alt="支付宝沙箱支付二维码"
                    src={qr}
                  />
                  <h2>支付宝扫码支付</h2>
                  <p>请使用沙箱版支付宝扫一扫</p>
                </>
              ) : (
                <>
                  <h2>付款码已过期</h2>
                  <button
                    className="action"
                    onClick={() => {
                      show(false);
                      openPayment();
                    }}
                  >
                    重新获取付款码
                  </button>
                </>
              )}
              <div className="pay-progress" role="status">
                {problem}
                {statusText}
              </div>
              {manual}
            </Popup>
          )}
          <button
            className="danger"
            onClick={() =>
              confirm(
                o.discount
                  ? "取消订单并退回库存和优惠券？过期券无法再使用。"
                  : "取消这笔订单并退回商品库存？",
              ) && send("cancel", { number })
            }
          >
            取消订单
          </button>
        </>
      )}
      {demoMode && o.status === "待发货" && (
        <button className="dark" onClick={() => send("dispatch", { number })}>
          模拟商家发货
        </button>
      )}
      {admin && o.status === "待发货" && (
        <>
          <h2>订单发货</h2>
          <form
            className="tools"
            onSubmit={(e) => send("ship", { number, ...data(e) })}
          >
            <label>
              快递公司
              <input required name="carrier" maxLength={40} />
            </label>
            <label>
              运单号
              <input required name="tracking" maxLength={60} />
            </label>
            <button className="dark">
              <Truck />
              确认发货
            </button>
          </form>
        </>
      )}
      {!!o.events.length && (
        <>
          <h2>物流跟踪</h2>
          <p>商家手动更新</p>
          <ol className="tracking">
            {o.events.map((e, i) => (
              <li key={i}>
                <b>{e.stage}</b>
                <small>{date(e.created)}</small>
                <div>{e.note}</div>
              </li>
            ))}
          </ol>
        </>
      )}
      {o.status === "待收货" && admin && last !== "已签收" && (
        <form
          key={o.events.length}
          className="tools"
          onSubmit={(e) => send("progress", { number, ...data(e) })}
        >
          <label>
            物流状态
            <select name="stage">
              {steps.slice(Math.max(0, steps.indexOf(last))).map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            物流信息
            <input required name="note" maxLength={160} />
          </label>
          <button className="dark">
            <Truck />
            更新物流
          </button>
        </form>
      )}
      {o.mine && o.status === "待收货" && (
        <button
          className="dark"
          onClick={() =>
            confirm("确认已经收到商品？") && send("receive", { number })
          }
        >
          <PackageCheck />
          确认收货
        </button>
      )}
      {o.mine && o.status === "已完成" && (
        <>
          <h2>评价商品</h2>
          {o.items.map((p) => (
            <div key={p.id} className="review-entry">
              <b>{p.title}</b>
              {o.reviewed.includes(p.id) ? (
                <p>
                  <Check />
                  已评价
                </p>
              ) : (
                <form
                  className="tools"
                  onSubmit={(e) => {
                    const b = data(e);
                    send("review", {
                      number,
                      pid: p.id,
                      stars: Number(b.stars),
                      body: b.body,
                    });
                  }}
                >
                  <label>
                    评分
                    <select name="stars">
                      {[5, 4, 3, 2, 1].map((n) => (
                        <option key={n} value={n}>
                          {n} 分
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    评价内容
                    <textarea maxLength={500} name="body" required />
                  </label>
                  <button className="dark">
                    <Send />
                    提交评价
                  </button>
                </form>
              )}
            </div>
          ))}
        </>
      )}
    </div>
  );
}
export function Dashboard({ s }: { s: State }) {
  const paid = s.orders.filter((o) => o.paid);
  return (
    <>
      <dl className="figures">
        {[
          ["已付金额", money(paid.reduce((sum, o) => sum + o.total, 0))],
          ["销量", s.sales.reduce((sum, p) => sum + p.sold, 0) + " 件"],
          ["待发货", paid.filter((o) => o.status === "待发货").length + " 单"],
        ].map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <div className="tools">
        <a className="action" href="#issues">
          <Ticket />
          优惠券管理
        </a>
        <a className="action" href="#moderate">
          <Star />
          评价管理
        </a>
      </div>
    </>
  );
}
export function OrdersFilter({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="statuses">
      {["全部", "待支付", "待发货", "待收货", "已完成", "已取消"].map((a) => (
        <button key={a} aria-pressed={a === value} onClick={() => onChange(a)}>
          {a}
        </button>
      ))}
    </div>
  );
}
export function Suggestions({ s, recent }: { s: State; recent: number[] }) {
  const sold = (id: number) => s.sales.find((x) => x.pid === id)?.sold || 0;
  const bought = s.orders
    .filter((o) => o.mine && o.paid)
    .flatMap((o) => o.items.map((i) => i.id));
  const ranks = new Map<string, number>();
  for (const id of [...bought, ...bought, ...recent]) {
    const p = s.products.find((p) => p.id === id);
    if (p) ranks.set(p.category, 1 + (ranks.get(p.category) || 0));
  }
  const score = (p: Product) =>
    (ranks.get(p.category) || 0) * 10 + Math.log1p(sold(p.id));
  const items = s.products
    .filter(
      (p) =>
        p.active && p.stock && !bought.includes(p.id) && p.id !== recent[0],
    )
    .sort((a, b) => score(b) - score(a) || b.id - a.id)
    .slice(0, 4);
  return items.length ? (
    <section className="suggestions">
      <h2>{ranks.size ? "猜你喜欢" : "更多好物"}</h2>
      <div className="grid">
        {items.map((p) => (
          <a key={p.id} href={"#item/" + p.id}>
            <img src={asset(p.image)} alt="" />
            <span>
              {p.title}
              <small>{money(p.price)}</small>
            </span>
            <ChevronRight />
          </a>
        ))}
      </div>
    </section>
  ) : null;
}
