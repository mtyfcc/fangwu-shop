import express from "express";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { one, all, run, digest, transaction } from "./storage.mjs";
import { extras, quote, install } from "./commerce.mjs";
import { notify } from "./payments.mjs";
const app = express();
app.post(
  "/api/alipay/notify",
  express.urlencoded({ extended: false, limit: "32kb" }),
  notify,
);
function requireThat(ok, message = "请核对填写内容", status = 400) {
  if (!ok) throw Object.assign(new Error(message), { publicStatus: status });
}
function integer(n, min = 1, max = Number.MAX_SAFE_INTEGER) {
  requireThat(
    Number.isSafeInteger(n) && n >= min && n <= max,
    "数值超出允许范围或不是整数",
  );
  return n;
}
function field(s, max, min = 1) {
  requireThat(
    typeof s === "string" &&
      s.trim().length >= min &&
      s.trim().length <= max &&
      !s.includes("\0"),
    "请检查必填项和文字长度",
  );
  return s.trim();
}
function session(res, uid = null) {
  const token = randomBytes(32).toString("hex"),
    maxAge = 30 * 86400000;
  run("insert into sessions values(?,?,?)", token, uid, Date.now() + maxAge);
  res.cookie("fw", token, { httpOnly: true, sameSite: "strict", maxAge });
  return token;
}
app.disable("x-powered-by");
app.use(express.static("dist"));
app.use(
  "/api",
  (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (req.method === "POST") {
      requireThat(
        req.is("application/json") &&
          (!req.headers.origin ||
            req.headers.origin === "http://127.0.0.1:9743" ||
            req.headers.origin === "http://127.0.0.1:" + req.socket.localPort),
        "请求来源无效",
        403,
      );
    }
    next();
  },
  express.json({ limit: "32kb" }),
);
function route(path, fn, read = false) {
  app[read ? "get" : "post"]("/api/" + path, async (req, res) => {
    const data = transaction(
      () => {
        let token = req.headers.cookie?.match(
          /(?:^|; *)fw=([a-f0-9]{64})(?:;|$)/,
        )?.[1];
        const current =
          token &&
          one(
            "select uid,name,role from sessions left join users on users.id=sessions.uid where token=? and expires>?",
            token,
            Date.now(),
          );
        if (!current) {
          requireThat(read, "会话已失效，请刷新后重试", 401);
          token = session(res);
        }
        const uid = current?.uid,
          owner = uid ? "u" + uid : "g" + token;
        if (!read)
          requireThat(
            req.body &&
              typeof req.body === "object" &&
              !Array.isArray(req.body),
          );
        return (
          fn({
            token,
            uid,
            owner,
            admin: current?.role === "admin",
            user: uid ? { name: current.name, role: current.role } : null,
            b: req.body,
            res,
          }) || {}
        );
      },
      !read || !req.headers.cookie?.includes("fw="),
    );
    res.json(typeof data === "function" ? await data() : data);
  });
}
const basket = (owner) =>
  all(
    "select p.*,c.qty from cart c join products p on p.id=c.pid where owner=? order by p.id",
    owner,
  );
function signed(uid) {
  requireThat(uid, "请先登录", 401);
}
route(
  "state",
  ({ admin, user, uid, owner }) => {
    const orders = uid
      ? all(
          "select number,created,status,address,total,discount,coupon,paid,carrier,tracking,started,payUntil,uid as ownerId from orders " +
            (admin ? "" : "where uid=? ") +
            "order by created desc",
          ...(admin ? [] : [uid]),
        )
      : [];
    for (const o of orders) {
      o.mine = o.ownerId === uid;
      delete o.ownerId;
      o.events = all(
        "select stage,note,created from logistics where number=? order by id",
        o.number,
      );
      o.reviewed = all("select pid from reviews where number=?", o.number).map(
        (r) => r.pid,
      );
      o.address = JSON.parse(o.address);
      o.items = all(
        "select pid as id,title,image,price,qty from lines where number=?",
        o.number,
      );
    }
    return {
      user,
      ...extras(uid, admin),
      products: all(
        "select * from products " +
          (admin ? "" : "where active=1 ") +
          "order by id",
      ),
      cart: basket(owner),
      addresses: uid
        ? all(
            "select id,recipient,phone,location from addresses where uid=? order by id desc",
            uid,
          )
        : [],
      orders,
    };
  },
  true,
);
for (const action of ["register", "login"])
  route(action, ({ b, token, uid, owner, res }) => {
    requireThat(!uid, "请先退出当前账号", 409);
    const name = field(b.name, 24, 3);
    requireThat(
      /^[a-zA-Z0-9_\u4e00-\u9fff]+$/.test(name),
      "账号限中文、字母、数字和下划线",
    );
    requireThat(
      typeof b.password === "string" &&
        b.password.length >= 8 &&
        b.password.length <= 100 &&
        b.password.trim(),
      "密码须为 8 至 100 位",
    );
    const found = one("select * from users where name=?", name);
    let id;
    if (action === "register") {
      requireThat(!found, "该账号已注册", 409);
      id = run(
        "insert into users(name,hash,role) values(?,?,'buyer')",
        name,
        digest(b.password),
      ).lastInsertRowid;
    } else {
      const hash = digest(b.password, found?.hash.split(":")[0]);
      requireThat(
        found && timingSafeEqual(Buffer.from(found.hash), Buffer.from(hash)),
        "账号或密码错误",
        401,
      );
      id = found.id;
    }
    for (const item of basket(owner)) {
      const qty =
        item.qty +
        (one("select qty from cart where owner=? and pid=?", "u" + id, item.id)
          ?.qty || 0);
      requireThat(
        qty <= 999,
        "合并后单品超过 999 件，请减少游客购物车数量",
        409,
      );
      run("insert or replace into cart values(?,?,?)", "u" + id, item.id, qty);
    }
    run("delete from cart where owner=?", owner);
    run("delete from sessions where token=?", token);
    session(res, id);
  });
route("logout", ({ token, uid, res }) => {
  signed(uid);
  run("delete from sessions where token=?", token);
  session(res);
});
route("cart", ({ b, owner }) => {
  const id = integer(b.id);
  const current =
    one("select qty from cart where owner=? and pid=?", owner, id)?.qty ?? 0;
  const conflict = "购物车数量已变化，请核对后再操作";
  if (b.expectedQty !== undefined) {
    requireThat(integer(b.expectedQty, 0, 999) === current, conflict, 409);
  }
  if (b.remove === true) {
    requireThat(b.delta === undefined && b.qty === undefined);
    run("delete from cart where owner=? and pid=?", owner, id);
    return;
  }
  let qty;
  if (b.delta !== undefined) {
    const delta = integer(b.delta, -999, 999);
    requireThat(delta !== 0 && b.qty === undefined);
    qty = current + delta;
    requireThat(
      qty >= 1 && qty <= 999,
      "请核对购物车，每件商品限 1 至 999 件",
      409,
    );
  } else {
    qty = integer(b.qty, 1, 999);
    requireThat(current === 0 || b.expectedQty !== undefined, conflict, 409);
  }
  const p = one("select stock from products where active=1 and id=?", id);
  requireThat(
    qty < current || (p && p.stock >= qty),
    "商品已下架或库存不足，请调整购物车",
    409,
  );
  run("insert or replace into cart values(?,?,?)", owner, id, qty);
});
route("address", ({ uid, b }) => {
  signed(uid);
  if (b.id !== undefined)
    requireThat(
      one("select id from addresses where uid=? and id=?", uid, integer(b.id)),
      "地址不存在",
      404,
    );
  if (b.remove === true) {
    run("delete from addresses where uid=? and id=?", uid, integer(b.id));
    return;
  }
  const values = [
    field(b.recipient, 40),
    field(b.phone, 11),
    field(b.location, 180, 4),
  ];
  requireThat(/^1[3-9]\d{9}$/.test(values[1]), "请输入 11 位手机号");
  if (b.id)
    run(
      "update addresses set recipient=?,phone=?,location=? where id=?",
      ...values,
      b.id,
    );
  else
    return {
      id: run(
        "insert into addresses(uid,recipient,phone,location) values(?,?,?,?)",
        uid,
        ...values,
      ).lastInsertRowid,
    };
  return { id: b.id };
});
route("product", ({ admin, b }) => {
  requireThat(admin, "仅管理员可操作", 403);
  const image = field(b.image, 500);
  requireThat(
    /^\/goods\/\d+\.jpg$/.test(image) || /^https:\/\/[^\s]+$/.test(image),
    "请使用 HTTPS 图片链接",
  );
  const values = [
    field(b.title, 60),
    field(b.category, 16),
    field(b.description, 600),
    image,
    integer(b.price, 0, 99999999),
    integer(b.stock, 0, 999999),
    integer(b.active, 0, 1),
  ];
  if (b.id === undefined)
    run(
      "insert into products(title,category,description,image,price,stock,active) values(?,?,?,?,?,?,?)",
      ...values,
    );
  else
    requireThat(
      run(
        "update products set title=?,category=?,description=?,image=?,price=?,stock=?,active=?,version=version+1 where id=? and version=?",
        ...values,
        integer(b.id),
        integer(b.version),
      ).changes,
      "库存或资料已变化，请刷新后重新编辑",
      409,
    );
});
function sameDestination(saved, request) {
  return (
    saved.id === request.addressId &&
    ["recipient", "phone", "location"].every(
      (k) => saved[k] === request.address?.[k],
    )
  );
}
function sameLine(saved, requested) {
  return (
    saved.id === requested?.id &&
    saved.qty === requested.qty &&
    saved.price === requested.price
  );
}
install({ route, requireThat, integer, field, signed });
route("order", ({ uid, owner, b }) => {
  const coupon = b.couponId == null ? null : integer(b.couponId);
  signed(uid);
  const key = field(b.key, 80, 16);
  const old = one(
    "select number,address,coupon,discount from orders where uid=? and request=?",
    uid,
    key,
  );
  if (old) {
    // A retry must match the committed snapshots even if the buyer has since edited the address book.
    const lines = all(
      "select pid as id,qty,price from lines where number=? order by pid",
      old.number,
    );
    requireThat(
      coupon === old.coupon &&
        old.discount === (b.discount ?? 0) &&
        Number.isSafeInteger(b.addressId) &&
        sameDestination(JSON.parse(old.address), b) &&
        Array.isArray(b.items) &&
        lines.length === b.items.length &&
        lines.every((line, i) => sameLine(line, b.items[i])),
      "该请求号已用于其他订单，请核对订单后重新提交",
      409,
    );
    return { number: old.number };
  }
  const address = one(
    "select id,recipient,phone,location from addresses where uid=? and id=?",
    uid,
    integer(b.addressId),
  );
  requireThat(address, "请重新选择收货地址", 404);
  requireThat(
    sameDestination(address, b),
    "收货信息已变更，请核对最新地址后重新提交",
    409,
  );
  const items = basket(owner);
  requireThat(
    items.length && Array.isArray(b.items) && items.length === b.items.length,
    "购物车发生变化，请重新确认",
    409,
  );
  let total = 0;
  for (const [i, p] of items.entries()) {
    const expected = b.items[i];
    requireThat(sameLine(p, expected), "价格或数量已变动，请重新确认", 409);
    requireThat(
      run(
        "update products set stock=stock-?,version=version+1 where id=? and stock>=? and active=1",
        p.qty,
        p.id,
        p.qty,
      ).changes,
      p.title + " 已下架或库存不足",
      409,
    );
    total += p.price * p.qty;
  }
  const discount = quote(uid, coupon, total, requireThat);
  requireThat(
    (b.discount ?? 0) === discount,
    "优惠金额已变更，请重新确认",
    409,
  );
  const due = integer(total - discount, 0);
  const number = Date.now() + randomBytes(6).toString("hex").toUpperCase();
  run(
    "insert into orders(number,uid,request,created,status,address,total,coupon,discount,paid) values(?,?,?,?,?,?,?,?,?,?)",
    number,
    uid,
    key,
    Date.now(),
    due === 0 ? "待发货" : "待支付",
    JSON.stringify(address),
    due,
    coupon,
    discount,
    due === 0 ? Date.now() : null,
  );
  if (coupon)
    requireThat(
      run(
        "update wallet set usedBy=? where uid=? and coupon=? and usedBy is null",
        number,
        uid,
        coupon,
      ).changes,
      "优惠券已使用",
      409,
    );
  for (const p of items)
    run(
      "insert into lines values(?,?,?,?,?,?)",
      number,
      p.id,
      p.title,
      p.image,
      p.price,
      p.qty,
    );
  run("delete from cart where owner=?", owner);
  return { number };
});
app.use((req, res) => res.status(404).json({ error: "未找到资源" }));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status =
    err.publicStatus ||
    (err.type === "entity.parse.failed" || err.type === "entity.too.large"
      ? 400
      : 500);
  if (status === 500)
    console.error(req.path, err.code, err.stack?.split("\n").slice(1, 4));
  res.status(status).json({
    error: err.publicStatus
      ? err.message
      : status === 400
        ? "请求数据有误"
        : "暂时无法完成操作，请稍后重试",
  });
});
app.listen(Number(process.env.PORT || 4174), "127.0.0.1", function () {
  console.log("http://127.0.0.1:" + this.address().port);
  process.send?.(this.address().port);
});
