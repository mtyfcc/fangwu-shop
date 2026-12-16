export function upgrade(db) {
  upgradeOrders(db);
  if (db.prepare("PRAGMA user_version").get().user_version >= 3) return;
  db.exec("BEGIN IMMEDIATE");
  try {
    if (db.prepare("PRAGMA user_version").get().user_version === 2) {
      db.exec(
        "ALTER TABLE orders ADD COLUMN payUntil INTEGER; PRAGMA user_version=3",
      );
      db.prepare(
        "UPDATE orders SET payUntil=? WHERE started=1 AND status='待支付'",
      ).run(Date.now() + 16 * 60000);
    }
    db.exec("COMMIT");
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}
function upgradeOrders(db) {
  if (db.prepare("PRAGMA user_version").get().user_version >= 2) return;
  db.exec("PRAGMA foreign_keys=OFF");
  try {
    db.exec("BEGIN IMMEDIATE");
    if (db.prepare("PRAGMA user_version").get().user_version < 2) {
      db.exec(`
 CREATE TABLE coupons(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('fixed','rate')),threshold INTEGER NOT NULL CHECK(threshold>=0),value INTEGER NOT NULL CHECK(value>0 AND (kind='fixed' OR value<100)),expires INTEGER NOT NULL,quota INTEGER NOT NULL CHECK(quota>0),active INTEGER NOT NULL DEFAULT 1 CHECK(active in (0,1))) STRICT;
 CREATE TABLE orders_v2(number TEXT PRIMARY KEY,uid INTEGER NOT NULL REFERENCES users,request TEXT NOT NULL,created INTEGER NOT NULL,status TEXT NOT NULL CHECK(status IN ('待支付','待发货','待收货','已完成','已取消')),address TEXT NOT NULL,total INTEGER NOT NULL CHECK(total>=0),discount INTEGER NOT NULL DEFAULT 0 CHECK(discount>=0),coupon INTEGER REFERENCES coupons,paid INTEGER,trade TEXT UNIQUE,carrier TEXT,tracking TEXT,started INTEGER NOT NULL DEFAULT 0 CHECK(started IN(0,1)),UNIQUE(uid,request)) STRICT;
 INSERT INTO orders_v2(number,uid,request,created,status,address,total) SELECT number,uid,request,created,status,address,total FROM orders;
 DROP TABLE orders;
 ALTER TABLE orders_v2 RENAME TO orders;
 CREATE TABLE wallet(uid INTEGER NOT NULL REFERENCES users,coupon INTEGER NOT NULL REFERENCES coupons,usedBy TEXT UNIQUE REFERENCES orders(number),PRIMARY KEY(uid,coupon)) STRICT;
 CREATE INDEX wallet_coupon ON wallet(coupon);
 CREATE TABLE logistics(id INTEGER PRIMARY KEY AUTOINCREMENT,number TEXT NOT NULL REFERENCES orders(number),stage TEXT NOT NULL,note TEXT NOT NULL,created INTEGER NOT NULL) STRICT;
 CREATE INDEX parcel ON logistics(number,id);
 CREATE TABLE reviews(id INTEGER PRIMARY KEY AUTOINCREMENT,number TEXT NOT NULL,pid INTEGER NOT NULL,stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 5),body TEXT NOT NULL,created INTEGER NOT NULL,visible INTEGER NOT NULL DEFAULT 1 CHECK(visible IN (0,1)),FOREIGN KEY(number,pid) REFERENCES lines(number,pid),UNIQUE(number,pid)) STRICT;
 CREATE INDEX ratings ON reviews(pid,visible);
 PRAGMA user_version=2;`);
      if (db.prepare("PRAGMA foreign_key_check").get())
        throw Error("订单外键校验失败");
    }
    db.exec("COMMIT");
  } catch (e) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw e;
  } finally {
    db.exec("PRAGMA foreign_keys=ON");
  }
}
