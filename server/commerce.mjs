import { one, all, run } from "./storage.mjs";
import { sandboxReady, payment } from "./payments.mjs";
export function extras(uid, admin) {
  const coupons = all(
    `select c.*,c.quota-(select count(*) from wallet where coupon=c.id) remaining,
 w.uid is not null claimed,w.usedBy is not null used,
 exists(select 1 from orders where number=w.usedBy and status='待支付') reserved from coupons c left join wallet w on w.coupon=c.id and w.uid=?
 where ?=1 or w.uid is not null or (c.active=1 and c.expires>?) order by c.id desc`,
    uid ?? null,
    Number(admin),
    Date.now(),
  );
  const reviews = all(
    `select r.id,pid,stars,body,r.created,visible from reviews r where visible=1 or ?=1 order by r.id desc`,
    Number(admin),
  );
  const sales = all(
    "select pid,sum(qty) sold from lines join orders using(number) where paid is not null group by pid",
  );
  return { coupons, reviews, sales, sandboxReady };
}
export function quote(uid, couponId, total, check) {
  if (!couponId) return 0;
  const c = one(
    "select * from coupons c join wallet w on w.coupon=c.id where w.uid=? and c.id=? and usedBy is null and expires>?",
    uid,
    couponId,
    Date.now(),
  );
  check(
    c && total >= c.threshold && total > 0,
    "优惠券不可用，请重新选择",
    409,
  );
  return c.kind === "fixed"
    ? Math.min(total, c.value)
    : total - Math.round((total * c.value) / 100);
}
export function install({ route, requireThat: check, integer, field, signed }) {
  const manager = (admin) => check(admin, "仅商家可操作", 403);
  function get(number, uid, admin = false) {
    const o = one("select * from orders where number=?", field(number, 64));
    check(o && (admin || o.uid === uid), "订单不存在", 404);
    return o;
  }
  route("coupon", ({ admin, b }) => {
    manager(admin);
    if (b.id !== undefined) {
      check(
        run(
          "update coupons set active=? where id=?",
          integer(b.active, 0, 1),
          integer(b.id),
        ).changes,
        "券不存在",
        404,
      );
      return;
    }
    check(["fixed", "rate"].includes(b.kind));
    const value = integer(b.value, 1, b.kind === "rate" ? 99 : 99999999);
    run(
      "insert into coupons(name,kind,threshold,value,expires,quota) values(?,?,?,?,?,?)",
      field(b.name, 40),
      b.kind,
      integer(b.threshold, 0, 99999999),
      value,
      integer(b.expires, Date.now() + 1, 8640000000000000),
      integer(b.quota, 1, 999999),
    );
  });
  route("claim", ({ uid, b }) => {
    signed(uid);
    const id = integer(b.id);
    const c = one(
      "select * from coupons where id=? and active=1 and expires>?",
      id,
      Date.now(),
    );
    check(
      c && one("select count(*) n from wallet where coupon=?", id).n < c.quota,
      "券已领完或已结束",
      409,
    );
    check(
      run("insert or ignore into wallet(uid,coupon) values(?,?)", uid, id)
        .changes,
      "已领取过该券",
      409,
    );
  });
  for (const action of ["pay", "sync", "cancel"])
    route(action, ({ uid, b }) => {
      signed(uid);
      const number = field(b.number, 64);
      return () => payment(action, uid, number);
    });
  const event = (number, stage, note) =>
    run(
      "insert into logistics(number,stage,note,created) values(?,?,?,?)",
      number,
      stage,
      note,
      Date.now(),
    );
  route("ship", ({ uid, b, admin }) => {
    manager(admin);
    const o = get(b.number, uid, true);
    check(o.status === "待发货", "只能对待发货订单发货", 409);
    const carrier = field(b.carrier, 40),
      tracking = field(b.tracking, 60);
    run(
      "update orders set status='待收货',carrier=?,tracking=? where number=?",
      carrier,
      tracking,
      o.number,
    );
    event(o.number, "已发货", carrier + " · " + tracking);
  });
  route("progress", ({ uid, admin, b }) => {
    manager(admin);
    const o = get(b.number, uid, true);
    check(o.status === "待收货", "当前订单不能更新物流", 409);
    const stages = ["已发货", "运输中", "派送中", "已签收"];
    const prev = one(
      "select stage from logistics where number=? order by id desc limit 1",
      o.number,
    );
    check(
      stages.indexOf(b.stage) > 0 &&
        stages.indexOf(b.stage) >= stages.indexOf(prev.stage) &&
        prev.stage !== "已签收",
      "物流状态不可回退或重复签收",
      409,
    );
    event(o.number, b.stage, field(b.note, 160));
  });
  route("receive", ({ uid, b }) => {
    signed(uid);
    const o = get(b.number, uid);
    check(o.status === "待收货", "仅待收货订单可确认", 409);
    run("update orders set status='已完成' where number=?", o.number);
    event(o.number, "已完成", "买家已确认收货");
  });
  route("review", ({ uid, b }) => {
    signed(uid);
    const o = get(b.number, uid),
      pid = integer(b.pid);
    check(
      o.status === "已完成" &&
        one("select pid from lines where number=? and pid=?", o.number, pid),
      "仅已收货的订单商品可评价",
      403,
    );
    check(
      run(
        "insert or ignore into reviews(number,pid,stars,body,created) values(?,?,?,?,?)",
        o.number,
        pid,
        integer(b.stars, 1, 5),
        field(b.body, 500),
        Date.now(),
      ).changes,
      "该商品已评价",
      409,
    );
  });
  route("moderate", ({ admin, b }) => {
    manager(admin);
    check(
      run(
        "update reviews set visible=? where id=?",
        integer(b.visible, 0, 1),
        integer(b.id),
      ).changes,
      "评价不存在",
      404,
    );
  });
}
