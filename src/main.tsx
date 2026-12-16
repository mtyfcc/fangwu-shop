import { useEffect, useState, useRef, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  Box,
  UserRound,
  Search,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  ArrowRight,
  ArrowLeft,
  ChevronRight,
  MapPin,
  Package,
  LogOut,
  Settings2,
  Pencil,
  ArrowUpDown,
  ShoppingBag,
  CheckCircle2,
  X,
  Layers,
  Headphones,
  Armchair,
  Bike,
  Watch,
} from "lucide-react";
import { ProductFeedback } from "./ProductFeedback";
import { demoMode, asset } from "./mode";
import { Featured } from "./Featured";
import "./style.css";
import { Ticket, SlidersHorizontal } from "lucide-react";
import {
  Coupons,
  Reviews,
  OrderPanel,
  CouponPicker,
  Dashboard,
  OrdersFilter,
  Suggestions,
  savings,
  money,
  type Details,
  type Commerce,
} from "./Commerce";
export type Product = {
  id: number;
  title: string;
  price: number;
  category: string;
  image: string;
  stock: number;
  description: string;
  active: number;
  version: number;
};
type Item = Pick<Product, "id" | "title" | "price" | "image"> & { qty: number };
type Address = {
  id: number;
  recipient: string;
  phone: string;
  location: string;
};
export type Order = Details & {
  number: string;
  address: Address;
  items: Item[];
  total: number;
  status: string;
  created: number;
};
export type State = Commerce & {
  user: null | { name: string; role: string };
  cart: (Product & Item)[];
  addresses: Address[];
  products: Product[];
  orders: Order[];
};
const go = (path: string) => (location.hash = path);
const route = () => location.hash.slice(1) || "home";
async function api(path = "state", body?: unknown) {
  if (demoMode) return (await import("./demo")).demoApi(path, body);
  const res = await fetch(
    "/api/" + path,
    body
      ? {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}
function Step({
  value,
  onChange,
  max,
}: {
  value: number;
  onChange: (n: number) => void;
  max: number;
}) {
  return (
    <div className="step">
      <button
        aria-label="减少数量"
        disabled={value <= 1}
        onClick={() => onChange(value - 1)}
      >
        <Minus />
      </button>
      {value}
      <button
        aria-label="增加数量"
        disabled={value >= Math.min(max, 999)}
        onClick={() => onChange(value + 1)}
      >
        <Plus />
      </button>
    </div>
  );
}
function ProductImage({ item }: { item: Pick<Product, "title" | "image"> }) {
  const [failed, set] = useState("");
  return failed === item.image ? (
    <div className="fallback">
      <Box /> 图片暂缺
    </div>
  ) : (
    <img
      src={asset(
        /^\/goods\/(0|2|6|7|9|12|15|17|18|20|21|23)\.jpg$/.test(item.image)
          ? item.image.replace("/goods/", "/goods/framed/")
          : item.image,
      )}
      alt={item.title}
      onError={() => set(item.image)}
    />
  );
}
function Lines({ items }: { items: Item[] }) {
  return (
    <>
      {items.map((p) => (
        <div className="line" key={p.id}>
          <ProductImage item={p} />
          <div className="grow">
            {p.title}
            <small>
              {money(p.price)} × {p.qty}
            </small>
          </div>
          <b>{money(p.qty * p.price)}</b>
        </div>
      ))}
    </>
  );
}
function App() {
  const [s, set] = useState<State>(),
    [page, setPage] = useState(route),
    [error, fail] = useState(""),
    [notice, tell] = useState(""),
    [cat, filter] = useState("全部"),
    [q, search] = useState(""),
    [sort, orderBy] = useState("默认排序"),
    [amount, count] = useState(1),
    [chosen, select] = useState(0),
    [busy, wait] = useState(false);
  const autoPay = useRef("");
  const pending = useRef<{ payload: string; key: string } | null>(null),
    timer = useRef(0);
  const [view, param, back] = page.split("/");
  const [minimum, setMin] = useState(""),
    [maximum, setMax] = useState(""),
    [volume, setVolume] = useState(""),
    [voucher, pick] = useState(0),
    [status, statusFilter] = useState("全部");
  const [recent, historyFor] = useState<number[]>([]);
  const identity = s?.user?.name;
  const itemReady = s?.products.some((p) => p.id === Number(param) && p.active);
  useEffect(() => {
    if (!s) return;
    const name = "fangwu-recent:" + (identity ? "user:" + identity : "guest");
    try {
      const value = JSON.parse(localStorage.getItem(name) || "[]");
      let list = Array.isArray(value) ? value.filter(Number.isSafeInteger) : [];
      if (view === "item" && itemReady) {
        list = [
          Number(param),
          ...list.filter((n) => n !== Number(param)),
        ].slice(0, 12);
        localStorage.setItem(name, JSON.stringify(list));
      }
      historyFor(list);
    } catch {
      historyFor([]);
    }
  }, [identity, page, itemReady, !!s]);
  useEffect(() => {
    statusFilter("全部");
    pick(0);
  }, [identity]);

  const refresh = async () => set(await api());
  useEffect(() => {
    refresh().catch(() => fail("暂时无法读取商城，请检查连接"));
    const change = () => {
      if (route() !== "order/" + autoPay.current) autoPay.current = "";
      setPage(route());
      count(1);
      fail("");
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  // Refresh a previously open order when the buyer or merchant returns.
  useEffect(() => {
    if (
      demoMode ||
      !identity ||
      busy ||
      !["orders", "order", "admin"].includes(view)
    )
      return;
    const controller = new AbortController();
    let reading = false;
    async function reloadOrders() {
      if (document.hidden || reading) return;
      reading = true;
      try {
        const response = await fetch("/api/state", {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) return;
        const data: State = await response.json();
        if (!controller.signal.aborted) set(data);
      } catch {
        // Keep the previous snapshot if the device is still offline.
      } finally {
        reading = false;
      }
    }
    // Pending payments have their own status query and snapshot refresh.
    const watching =
      view === "order" &&
      s?.sandboxReady &&
      s.orders.some(
        (o) =>
          o.number === param && o.mine && o.started && o.status === "待支付",
      );
    if (watching) return;
    const timer = window.setTimeout(reloadOrders, 100);
    window.addEventListener("focus", reloadOrders);
    document.addEventListener("visibilitychange", reloadOrders);
    return () => {
      clearTimeout(timer);
      controller.abort();
      window.removeEventListener("focus", reloadOrders);
      document.removeEventListener("visibilitychange", reloadOrders);
    };
  }, [
    identity,
    busy,
    page,
    s?.orders.find((o) => o.number === param)?.status,
    s?.sandboxReady,
  ]);
  function toast(message: string) {
    tell(message);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => tell(""), 2000);
  }
  async function send(path: string, body: object, next?: (r: any) => void) {
    if (busy) return;
    wait(true);
    fail("");
    try {
      const result = await api(path, body);
      if (path === "cart" || path === "logout") {
        pending.current = null;
        pick(0);
      }
      if (path === "order") {
        pending.current = null;
        try {
          await refresh();
        } catch {
          // The server already committed the order. Do not leave a stale checkout available.
          set(undefined);
          go("order/" + result.number);
          location.reload();
          return;
        }
        next?.(result);
        return;
      }
      await refresh();
      next?.(result);
    } catch (e) {
      fail(
        e instanceof TypeError
          ? "连接中断，请刷新后核对操作结果"
          : (e as Error).message,
      );
      if (path === "order" && !(e instanceof TypeError)) pending.current = null;
      if (
        [
          "order",
          "cart",
          "claim",
          "pay",
          "sync",
          "ship",
          "progress",
          "receive",
          "cancel",
          "review",
        ].includes(path)
      )
        await refresh().catch(() => {});
    } finally {
      wait(false);
    }
  }
  if (!s)
    return (
      <div className="empty">
        {error || "正在载入商品…"}
        {error && <button onClick={() => location.reload()}>重试</button>}
      </div>
    );
  const { cart, products, user, orders, addresses } = s;
  const admin = user?.role === "admin",
    total = cart.reduce((a, p) => a + p.price * p.qty, 0),
    qty = cart.reduce((a, p) => a + p.qty, 0);
  const eligible = s.coupons.filter(
    (c) =>
      c.claimed &&
      !c.used &&
      c.expires > Date.now() &&
      total >= c.threshold &&
      total > 0,
  );
  const chosenCoupon =
    view === "checkout" ? eligible.find((c) => c.id === voucher) : undefined;
  const discount = chosenCoupon ? savings(chosenCoupon, total) : 0;
  const sold = (id: number) => s.sales.find((v) => v.pid === id)?.sold || 0;
  const invalid = cart.some((p) => !p.active || p.qty > p.stock);
  const product = products.find((p) => p.id === Number(param));
  const selected = addresses.find((a) => a.id === chosen) || addresses[0];
  const address = addresses.find((a) => a.id === Number(param));
  const current = orders.find((o) => o.number === param);
  const shelf = products.filter((p) => p.active);
  const cats = ["全部", ...new Set(shelf.map((p) => p.category))];
  const matches = shelf.filter(
    (p) =>
      p.price >= Math.round(Number(minimum) * 100) &&
      (!maximum || p.price <= Math.round(Number(maximum) * 100)) &&
      sold(p.id) >= Number(volume) &&
      (cat === "全部" || cat === p.category) &&
      (p.title + p.category).toLowerCase().includes(q.toLowerCase().trim()),
  );
  if (sort === "销量优先") matches.sort((a, b) => sold(b.id) - sold(a.id));
  else if (sort !== "默认排序")
    matches.sort(
      (a, b) => (a.price - b.price) * (sort === "价格从低到高" ? 1 : -1),
    );
  const add = (p: Product, n = 1) =>
    send("cart", { id: p.id, delta: n }, () => toast("已加入购物车"));
  function submitOrder() {
    if (busy || !selected || invalid || !cart.length) return;
    const body = {
      addressId: selected.id,
      couponId: chosenCoupon?.id ?? null,
      discount,
      address: selected,
      items: cart.map(({ id, price, qty }) => ({ id, price, qty })),
    };
    const payload = JSON.stringify([user?.name, body]);
    if (pending.current?.payload !== payload)
      pending.current = { payload, key: crypto.randomUUID() };
    return send("order", { ...body, key: pending.current.key }, (r) => {
      pick(0);
      autoPay.current = r.number;
      go("order/" + r.number);
      toast("订单已创建");
    });
  }
  const reset = () => {
    setMin("");
    setMax("");
    setVolume("");
    orderBy("默认排序");
    filter("全部");
    search("");
    go("home");
    window.scrollTo(0, 0);
  };
  const icons: Record<string, typeof Box> = {
    全部: Layers,
    数码影音: Headphones,
    运动出行: Bike,
    家居生活: Armchair,
    穿搭配饰: Watch,
  };
  const empty = (label: string) => (
    <section className={view === "home" ? "empty empty-search" : "empty"}>
      <ShoppingBag />
      <h2>{label}</h2>
      <button className="dark" onClick={reset}>
        去逛逛
      </button>
    </section>
  );
  const title = (label: string, href = "home") => (
    <div className="title">
      <a href={"#" + href} aria-label="返回">
        <ArrowLeft />
      </a>
      <h1>{label}</h1>
    </div>
  );
  const auth = (register: boolean, destination: string) => (
    <form
      className="form"
      key={String(register)}
      onSubmit={(e) => {
        e.preventDefault();
        send(
          register ? "register" : "login",
          Object.fromEntries(new FormData(e.currentTarget)),
          () => go(destination),
        );
      }}
    >
      <h1>{register ? "注册账号" : "登录方物"}</h1>
      <label>
        账号
        <input
          name="name"
          autoComplete="username"
          placeholder="3 至 24 位中文、字母、数字或下划线"
          required
          minLength={3}
          maxLength={24}
        />
      </label>
      <label>
        密码
        <input
          type="password"
          name="password"
          autoComplete={register ? "new-password" : "current-password"}
          placeholder="至少 8 位"
          minLength={8}
          maxLength={100}
          required
        />
      </label>
      <button className="dark">{register ? "注册并登录" : "登录"}</button>
      <div className="switch-auth">
        {register ? "已有账号？" : "还没有账号？"}
        <a
          className="action"
          href={"#" + (register ? "login" : "register") + "/" + destination}
        >
          {register ? "去登录" : "立即注册"}
        </a>
      </div>
    </form>
  );
  const locationText = (a: Address) => (
    <span className="grow">
      <b>
        {a.recipient}　{a.phone}
      </b>
      <small>{a.location}</small>
    </span>
  );
  const home = (
    <>
      {!q && !minimum && !maximum && !volume && cat === "全部" && (
        <Featured products={shelf} />
      )}
      <section className="bar">
        <h2>{q ? "搜索结果" : "全部商品"}</h2>
        <div className="tabs">
          {cats.map((c) => {
            const Icon = icons[c] || Box;
            return (
              <button
                key={c}
                aria-pressed={c === cat}
                onClick={() => filter(c)}
              >
                <Icon />
                {c}
              </button>
            );
          })}
        </div>
        <label className="sort">
          <ArrowUpDown />
          <select
            aria-label="商品排序"
            value={sort}
            onChange={(e) => orderBy(e.target.value)}
          >
            {["默认排序", "销量优先", "价格从低到高", "价格从高到低"].map(
              (v) => (
                <option key={v}>{v}</option>
              ),
            )}
          </select>
        </label>
      </section>
      <div className="filter-tools">
        <SlidersHorizontal />
        <input
          type="number"
          aria-label="最低价"
          placeholder="最低价"
          min="0"
          step=".01"
          value={minimum}
          onChange={(e) => setMin(e.target.value)}
        />
        至
        <input
          type="number"
          aria-label="最高价"
          placeholder="最高价"
          min="0"
          step=".01"
          value={maximum}
          onChange={(e) => setMax(e.target.value)}
        />
        <input
          aria-label="最低销量"
          type="number"
          min="0"
          placeholder="最低销量"
          value={volume}
          onChange={(e) => setVolume(e.target.value)}
        />
        {(minimum ||
          maximum ||
          volume ||
          q ||
          cat !== "全部" ||
          sort !== "默认排序") && (
          <button className="action" onClick={reset}>
            清空筛选
          </button>
        )}
        <a className="action" href="#coupons">
          <Ticket />
          领券中心
        </a>
      </div>
      <div className="grid">
        {matches.map((p) => (
          <article key={p.id}>
            <a href={"#item/" + p.id}>
              <div className="photo">
                <ProductImage item={p} />
              </div>
              <h3>{p.title}</h3>
              <small>已售 {sold(p.id)} 件</small>
            </a>
            <div className="buy">
              <b>{money(p.price)}</b>
              <button
                className="circle"
                disabled={!p.stock}
                title={p.stock ? "加入购物车" : "已售罄"}
                aria-label={"加入购物车 " + p.title}
                onClick={() => add(p)}
              >
                {p.stock ? <ShoppingCart /> : "售罄"}
              </button>
            </div>
          </article>
        ))}
      </div>
      {!matches.length && empty("没有找到相关商品")}
      {!!matches.length &&
        !q &&
        cat === "全部" &&
        !minimum &&
        !maximum &&
        !volume && <Suggestions s={s} recent={recent} />}
    </>
  );
  const checkout = view === "checkout";
  const loginRequired = [
    "orders",
    "coupons",
    "issues",
    "moderate",
    "order",
    "addresses",
    "address",
    "checkout",
    "admin",
    "edit",
    "account",
  ].includes(view);
  function saveProduct(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(e.currentTarget));
    send(
      "product",
      {
        ...product,
        ...b,
        stock: Number(b.stock),
        price: Math.round(Number(b.price) * 100),
        active: Number(b.active),
      },
      () => {
        filter("全部");
        go("admin");
        toast("商品已保存");
      },
    );
  }
  let content;
  if (!user && (loginRequired || view === "login" || view === "register"))
    content = auth(
      view === "register",
      loginRequired ? view : param || "account",
    );
  else if (view === "coupons" || (admin && view === "issues"))
    content = (
      <>
        {title(
          view === "issues" ? "优惠券管理" : "领券中心",
          view === "issues"
            ? "admin"
            : param === "checkout"
              ? "checkout"
              : "home",
        )}
        <Coupons s={s} send={send} manage={view === "issues"} />
        {param === "checkout" && (
          <a className="action" href="#checkout">
            返回结算
          </a>
        )}
      </>
    );
  else if (view === "moderate" && admin)
    content = (
      <>
        {title("评价管理", "admin")}
        <Reviews s={s} send={send} />
      </>
    );
  else if (view === "home") content = home;
  else if (view === "item" && product && product.active)
    content = (
      <>
        {title("商品详情")}
        <div className="detail">
          <ProductImage item={product} />
          <div>
            <small>{product.category}</small>
            <h1>{product.title}</h1>
            <strong>{money(product.price)}</strong>
            <p>{product.description}</p>
            <small>已售 {sold(product.id)} 件</small>
            <div className="row">
              <Step value={amount} onChange={count} max={product.stock} />
              <small>库存 {product.stock} 件</small>
            </div>
            <div className="row">
              <button
                className="dark"
                disabled={!product.stock}
                onClick={() => add(product, amount)}
              >
                <ShoppingCart />
                {product.stock ? "加入购物车" : "已售罄"}
              </button>
              <a className="action" href="#cart">
                查看购物车
                <ChevronRight />
              </a>
            </div>
          </div>
        </div>
        <ProductFeedback product={product} reviews={s.reviews} />
        <Suggestions s={s} recent={recent} />
      </>
    );
  else if (view === "cart" || checkout)
    content = (
      <>
        {title(checkout ? "确认订单" : "购物车", checkout ? "cart" : "home")}
        {!cart.length ? (
          empty("购物车还是空的")
        ) : (
          <div className="columns">
            <section>
              {checkout ? (
                <>
                  <div className="row">
                    <h2 className="grow">收货地址</h2>
                    {!demoMode && (
                      <a className="action" href="#address/new/checkout">
                        <Plus />
                        新增地址
                      </a>
                    )}
                  </div>
                  {addresses.map((a) => (
                    <div key={a.id} className="line">
                      <label className="row grow">
                        <input
                          type="radio"
                          name="address"
                          checked={a.id === selected.id}
                          onChange={() => select(a.id)}
                        />
                        {locationText(a)}
                      </label>
                      {!demoMode && (
                        <a
                          href={"#address/" + a.id + "/checkout"}
                          className="action"
                          aria-label="编辑地址"
                        >
                          <Pencil />
                        </a>
                      )}
                    </div>
                  ))}
                  {!selected && <p>请先添加收货地址</p>}
                  <h2>商品明细</h2>
                  <Lines items={cart} />
                </>
              ) : (
                cart.map((p) => (
                  <div className="line" key={p.id}>
                    <ProductImage item={p} />
                    <div className="grow">
                      <b>{p.title}</b>
                      <small>
                        {money(p.price)}　
                        {!p.active
                          ? "已下架"
                          : p.stock < p.qty
                            ? "仅剩 " + p.stock + " 件"
                            : ""}
                      </small>
                      <Step
                        value={p.qty}
                        max={p.stock}
                        onChange={(qty) =>
                          send("cart", { id: p.id, delta: qty - p.qty })
                        }
                      />
                    </div>
                    <b>{money(p.price * p.qty)}</b>
                    <button
                      className="danger"
                      title="删除商品"
                      onClick={() =>
                        send("cart", {
                          id: p.id,
                          remove: true,
                          expectedQty: p.qty,
                        })
                      }
                    >
                      <Trash2 />
                    </button>
                  </div>
                ))
              )}
            </section>
            <aside>
              <h2>订单合计</h2>
              <p>共 {qty} 件商品</p>
              {checkout && (
                <CouponPicker
                  total={total}
                  coupons={eligible}
                  chosen={chosenCoupon}
                  pick={pick}
                />
              )}
              <strong>{money(total - discount)}</strong>
              {invalid && (
                <p>
                  部分商品库存不足或已下架，
                  {checkout ? (
                    <a className="action" href="#cart">
                      返回购物车调整
                    </a>
                  ) : (
                    "请调整数量或移除商品"
                  )}
                  。
                </p>
              )}
              <button
                className="dark"
                disabled={invalid || (checkout && !selected)}
                onClick={() =>
                  checkout
                    ? submitOrder()
                    : go(user ? "checkout" : "login/checkout")
                }
              >
                {checkout ? (demoMode ? "提交模拟订单" : "提交订单") : "去结算"}
                <ArrowRight />
              </button>
            </aside>
          </div>
        )}
      </>
    );
  else if (!demoMode && view === "address" && (address || param === "new"))
    content = (
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          send(
            "address",
            {
              id: address?.id,
              ...Object.fromEntries(new FormData(e.currentTarget)),
            },
            (r) => {
              select(r.id);
              go(back || "addresses");
            },
          );
        }}
      >
        {title(address ? "编辑地址" : "新增地址", back || "addresses")}
        <label>
          收货人
          <input
            name="recipient"
            autoComplete="name"
            required
            maxLength={40}
            defaultValue={address?.recipient}
          />
        </label>
        <label>
          手机号码
          <input
            name="phone"
            type="tel"
            required
            pattern="1[3-9][0-9]{9}"
            maxLength={11}
            defaultValue={address?.phone}
          />
        </label>
        <label>
          详细地址
          <textarea
            name="location"
            required
            placeholder="省、市、区、街道和门牌号"
            minLength={4}
            maxLength={180}
            defaultValue={address?.location}
          />
        </label>
        <button className="dark">保存地址</button>
      </form>
    );
  else if (!demoMode && view === "addresses")
    content = (
      <>
        {title("收货地址", "account")}
        <a href="#address/new" className="dark">
          <Plus />
          新增地址
        </a>
        {addresses.map((a) => (
          <div key={a.id} className="line">
            {locationText(a)}
            <a className="action" title="编辑地址" href={"#address/" + a.id}>
              <Pencil />
            </a>
            <button
              className="danger"
              title="删除地址"
              onClick={() =>
                confirm("确定删除这条收货地址？") &&
                send("address", { id: a.id, remove: true })
              }
            >
              <Trash2 />
            </button>
          </div>
        ))}
      </>
    );
  else if (view === "orders")
    content = (
      <>
        {title(admin ? "全部订单" : "我的订单")}
        <OrdersFilter value={status} onChange={statusFilter} />
        {!orders.some((o) => status === "全部" || o.status === status) && (
          <p>暂无相关订单</p>
        )}
        {orders
          .filter((o) => status === "全部" || o.status === status)
          .map((o) => (
            <a key={o.number} href={"#order/" + o.number} className="line">
              <ProductImage item={o.items[0]} />
              <div className="grow">
                <b>
                  {o.items[0].title} 等 {o.items.reduce((n, p) => n + p.qty, 0)}{" "}
                  件
                </b>
                <small>
                  {new Date(o.created).toLocaleString()}　
                  {admin && o.address.recipient}
                </small>
                <small>{o.number}</small>
              </div>
              <div>
                {money(o.total)}
                <small className="pending" data-status={o.status}>
                  {o.status}
                </small>
              </div>
              <span className="action see-order">
                <span>查看详情</span>
                <ChevronRight />
              </span>
            </a>
          ))}
      </>
    );
  else if (view === "order" && current)
    content = (
      <>
        {title("订单详情", "orders")}
        <div className="columns">
          <section>
            <div className="line">
              <MapPin />
              {locationText(current.address)}
            </div>
            <Lines items={current.items} />
            <OrderPanel
              key={current.number}
              autoOpen={autoPay.current === current.number}
              o={current}
              s={s}
              send={send}
              busy={busy}
              update={set}
            />
          </section>
          <aside>
            <h2 className="pending" data-status={current.status}>
              {current.status}
            </h2>
            <small>订单号 {current.number}</small>
            <p>{new Date(current.created).toLocaleString()}</p>
            {current.discount > 0 && (
              <small>优惠券已抵扣 {money(current.discount)}</small>
            )}
            <strong>{money(current.total)}</strong>
            <a className="dark" href="#orders">
              查看订单列表
            </a>
          </aside>
        </div>
      </>
    );
  else if (view === "admin" && admin)
    content = (
      <>
        {title("商品管理", "account")}
        <Dashboard s={s} />
        <div className="row">
          <a className="dark" href="#edit/new">
            <Plus />
            新增商品
          </a>
          <a className="action" href="#orders">
            全部订单 <ChevronRight />
          </a>
        </div>
        {products.map((p) => (
          <div className="line" key={p.id}>
            <ProductImage item={p} />
            <div className="grow">
              {p.title}
              <small>
                {money(p.price)} · 库存 {p.stock} · 已售 {sold(p.id)}
              </small>
            </div>
            <button
              className={p.active ? "danger" : "action"}
              onClick={() =>
                send("product", { ...p, active: 1 - p.active }, () =>
                  toast(p.active ? "已下架" : "已上架"),
                )
              }
            >
              {p.active ? "下架" : "上架"}
            </button>
            <a className="action" title="编辑商品" href={"#edit/" + p.id}>
              <Pencil />
            </a>
          </div>
        ))}
      </>
    );
  else if (view === "edit" && admin && (product || param === "new"))
    content = (
      <form className="form" onSubmit={saveProduct}>
        {title(product ? "编辑商品" : "新增商品", "admin")}
        <label>
          商品名
          <input
            name="title"
            required
            maxLength={60}
            defaultValue={product?.title}
          />
        </label>
        <label>
          分类
          <input
            name="category"
            list="cats"
            required
            maxLength={16}
            defaultValue={product?.category}
          />
        </label>
        <datalist id="cats">
          {cats.slice(1).map((c) => (
            <option key={c}>{c}</option>
          ))}
        </datalist>
        <label>
          图片链接
          <input
            name="image"
            required
            placeholder="https://"
            defaultValue={product?.image}
          />
        </label>
        <label>
          商品介绍
          <textarea
            name="description"
            required
            maxLength={600}
            defaultValue={product?.description}
          />
        </label>
        <div className="row">
          <label>
            价格（元）
            <input
              name="price"
              required
              type="number"
              min={0}
              max={999999.99}
              step="0.01"
              defaultValue={product ? product.price / 100 : ""}
            />
          </label>
          <label>
            库存（件）
            <input
              name="stock"
              required
              type="number"
              min={0}
              max={999999}
              defaultValue={product?.stock}
            />
          </label>
        </div>
        <label>
          状态
          <select name="active" defaultValue={product?.active ?? 1}>
            <option value="1">上架</option>
            <option value="0">下架</option>
          </select>
        </label>
        <button className="dark">保存商品</button>
      </form>
    );
  else if (user && ["login", "register", "account"].includes(view))
    content = (
      <div className="form">
        {title(user.name)}
        {admin && (
          <a className="action" href="#admin">
            <Settings2 />
            商品管理
          </a>
        )}
        <a className="action" href="#orders">
          <Package />
          {admin ? "全部订单" : "我的订单"}
        </a>
        <a className="action" href="#coupons">
          <Ticket />
          我的优惠券
        </a>
        {!demoMode && (
          <a className="action" href="#addresses">
            <MapPin />
            收货地址
          </a>
        )}
        <button className="dark" onClick={() => send("logout", {}, reset)}>
          <LogOut />
          {demoMode ? "重置体验" : "退出登录"}
        </button>
      </div>
    );
  else content = empty("当前内容不可用");
  return (
    <>
      {demoMode && (
        <div className="demo-notice">
          作品演示 · 仅模拟交易，无需付款{" "}
          <a
            className="action"
            href="https://github.com/mtyfcc/fangwu-shop"
            target="_blank"
            rel="noreferrer"
          >
            查看源码 ↗
          </a>
        </div>
      )}
      <header>
        <nav>
          <button className="brand" onClick={reset}>
            <i>
              <Box />
            </i>
            方物商店
          </button>
          <button
            className={"navlink " + (view === "home" ? "active" : "")}
            onClick={reset}
          >
            商城首页
          </button>
          <a className="navlink" href="#orders">
            {admin ? "全部订单" : "我的订单"}
          </a>
          {admin && (
            <a className="navlink" href="#admin">
              商品管理
            </a>
          )}
          <label className="search">
            <Search />
            <input
              type="search"
              aria-label="搜索商品"
              placeholder="搜索商品"
              value={q}
              onChange={(e) => {
                search(e.target.value);
                go("home");
              }}
            />
          </label>
          <a
            href="#account"
            className={user ? "account" : "account sign-in"}
            aria-label={user ? "个人中心" : "登录或注册"}
          >
            <UserRound />
            <span>{user?.name || "登录 / 注册"}</span>
          </a>
          <a href="#cart" className="cart" aria-label={"购物车 " + qty}>
            <ShoppingCart />
            <span>购物车</span>
            <em>{qty}</em>
          </a>
        </nav>
      </header>
      <main key={page} inert={busy}>
        {content}
      </main>
      {busy && (
        <div role="status" className="toast">
          处理中…
        </div>
      )}
      {error ? (
        <button role="alert" className="toast err" onClick={() => fail("")}>
          {error}
          <X />
        </button>
      ) : (
        notice && (
          <div className="toast" role="status">
            <CheckCircle2 />
            {notice}
          </div>
        )
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
