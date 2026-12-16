import catalog from "../server/catalog.json";
import type { State, Order } from "./main";

// This module is only loaded by the static portfolio build.
const storageKey = "fangwu-portfolio-v1";
type DemoOrder = Order & { coupon: number | null };
type DemoState = Omit<State, "orders"> & { orders: DemoOrder[] };
function seed(): DemoState {
  return {
    user: { role: "buyer", name: "体验访客" },
    products: catalog.map(
      ([image, title, category, price, description], i) => ({
        id: i + 1,
        title: String(title),
        category: String(category),
        price: Number(price) * 100,
        description: String(description),
        image: "/goods/" + image + ".jpg",
        stock: 30,
        active: 1,
        version: 1,
      }),
    ),
    cart: [],
    orders: [],
    reviews: [],
    sales: [],
    sandboxReady: false,
    addresses: [
      {
        id: 1,
        recipient: "体验访客",
        phone: "",
        location: "方物路 1 号 · 示例地址，无需填写",
      },
    ],
    coupons: [
      {
        id: 1,
        name: "体验券",
        kind: "fixed",
        threshold: 10000,
        value: 2000,
        expires: Date.now() + 7 * 86400000,
        quota: 1,
        remaining: 1,
        active: 1,
        claimed: 0,
        used: 0,
        reserved: 0,
      },
    ],
  };
}
function load(): DemoState {
  try {
    const raw = sessionStorage.getItem(storageKey);
    if (raw) return JSON.parse(raw);
  } catch {}
  return seed();
}
let state = load();
type Payload = {
  id: number;
  delta: number;
  remove: boolean;
  number: string;
  couponId: number | null;
  pid: number;
  body: string;
  stars: number;
};
export function demoApi(path: string, body: unknown) {
  if (path === "state") return structuredClone(state);
  const b = body as Payload;
  const coupon = state.coupons[0];
  let number = "";
  if (path === "logout") {
    state = seed();
    try {
      localStorage.removeItem("fangwu-recent:user:体验访客");
    } catch {}
  } else if (path === "cart") {
    const p = state.products.find((p) => p.id === b.id)!;
    const item = state.cart.find((p) => p.id === b.id);
    const qty = b.remove ? 0 : (item?.qty || 0) + b.delta;
    if (qty > p.stock || qty < 0) throw Error("请核对库存");
    if (!qty) state.cart = state.cart.filter((p) => p.id !== b.id);
    else if (item) item.qty = qty;
    else state.cart.push({ ...p, qty });
  } else if (path === "claim") {
    coupon.claimed = 1;
    coupon.remaining = 0;
  } else if (path === "order") {
    const items = state.cart;
    if (!items.length) throw Error("购物车为空");
    const subtotal = items.reduce((sum, p) => sum + p.qty * p.price, 0);
    const discount =
      b.couponId === coupon.id &&
      coupon.claimed &&
      !coupon.used &&
      subtotal >= coupon.threshold
        ? coupon.value
        : 0;
    if (discount) coupon.used = coupon.reserved = 1;
    for (const line of items) state.products[line.id - 1].stock -= line.qty;
    number = "DEMO" + Date.now();
    state.orders.unshift({
      number,
      items,
      created: Date.now(),
      status: "待支付",
      address: state.addresses[0],
      total: subtotal - discount,
      discount,
      coupon: discount ? coupon.id : null,
      paid: null,
      started: 0,
      payUntil: null,
      events: [],
      reviewed: [],
      mine: true,
    });
    state.cart = [];
  } else {
    const o = state.orders.find((o) => o.number === b.number);
    if (!o) throw Error("演示订单不存在");
    const created = Date.now();
    if (path === "cancel" && o.status === "待支付") {
      o.status = "已取消";
      if (o.coupon) coupon.used = coupon.reserved = 0;
      for (const line of o.items) state.products[line.id - 1].stock += line.qty;
    } else if (path === "simulate" && o.status === "待支付") {
      o.paid = created;
      o.status = "待发货";
      if (o.coupon) coupon.reserved = 0;
      for (const line of o.items) {
        const sale = state.sales.find((s) => s.pid === line.id);
        if (sale) sale.sold += line.qty;
        else state.sales.push({ pid: line.id, sold: line.qty });
      }
    } else if (path === "dispatch" && o.status === "待发货") {
      o.status = "待收货";
      o.events.push({
        stage: "已发货",
        created,
        note: "演示快递 · " + o.number,
      });
    } else if (path === "receive" && o.status === "待收货") {
      o.status = "已完成";
      o.events.push({ stage: "已完成", created, note: "已确认收货" });
    } else if (
      path === "review" &&
      o.status === "已完成" &&
      !o.reviewed.includes(b.pid)
    ) {
      if (!b.body.trim()) throw Error("请填写评价");
      o.reviewed.push(b.pid);
      state.reviews.unshift({
        pid: b.pid,
        body: b.body,
        stars: b.stars,
        created,
        id: created,
        visible: 1,
      });
    } else throw Error("请检查演示订单状态");
  }
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(state));
  } catch {}
  return { number };
}
