import { upgrade } from "./upgrade.mjs";
import { DatabaseSync } from "node:sqlite";
import { randomBytes, scryptSync } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import catalog from "./catalog.json" with { type: "json" };
const directory = process.env.SHOP_DATA || "data";
mkdirSync(directory, { recursive: true });
export const db = new DatabaseSync(directory + "/shop.sqlite");
export const run = (sql, ...args) => db.prepare(sql).run(...args);
export const all = (sql, ...args) => db.prepare(sql).all(...args);
export const one = (sql, ...args) => db.prepare(sql).get(...args);
export function transaction(fn, write = true) {
  db.exec(write ? "BEGIN IMMEDIATE" : "BEGIN");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
export function digest(password, salt = randomBytes(16).toString("hex")) {
  return salt + ":" + scryptSync(password, salt, 64).toString("hex");
}
db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL COLLATE NOCASE UNIQUE,hash TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('buyer','admin'))) STRICT;
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,uid INTEGER REFERENCES users,expires INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,category TEXT NOT NULL,description TEXT NOT NULL,image TEXT NOT NULL,price INTEGER NOT NULL CHECK(price BETWEEN 0 AND 99999999),stock INTEGER NOT NULL CHECK(stock BETWEEN 0 AND 999999),active INTEGER NOT NULL CHECK(active IN (0,1)),version INTEGER NOT NULL DEFAULT 1) STRICT;
CREATE TABLE IF NOT EXISTS cart(owner TEXT NOT NULL,pid INTEGER NOT NULL REFERENCES products,qty INTEGER NOT NULL CHECK(qty BETWEEN 1 AND 999),PRIMARY KEY(owner,pid)) STRICT;
CREATE TABLE IF NOT EXISTS addresses(id INTEGER PRIMARY KEY AUTOINCREMENT,uid INTEGER NOT NULL REFERENCES users,recipient TEXT NOT NULL,phone TEXT NOT NULL,location TEXT NOT NULL) STRICT;
CREATE INDEX IF NOT EXISTS addr_user ON addresses(uid);
CREATE TABLE IF NOT EXISTS orders(number TEXT PRIMARY KEY,uid INTEGER NOT NULL REFERENCES users,request TEXT NOT NULL,created INTEGER NOT NULL,status TEXT NOT NULL CHECK(status='待支付'),address TEXT NOT NULL,total INTEGER NOT NULL CHECK(total>=0),UNIQUE(uid,request)) STRICT;
CREATE TABLE IF NOT EXISTS lines(number TEXT NOT NULL REFERENCES orders,pid INTEGER NOT NULL REFERENCES products,title TEXT NOT NULL,image TEXT NOT NULL,price INTEGER NOT NULL CHECK(price>=0),qty INTEGER NOT NULL CHECK(qty BETWEEN 1 AND 999),PRIMARY KEY(number,pid)) STRICT;`);
upgrade(db);
transaction(() => {
  if (!one("select id from users where role=?", "admin")) {
    const password =
      process.env.SHOP_ADMIN_PASSWORD || randomBytes(12).toString("base64url");
    if (!process.env.SHOP_ADMIN_PASSWORD)
      writeFileSync(directory + "/admin.txt", "admin\n" + password + "\n", {
        mode: 0o600,
        flag: "wx",
      });
    run(
      "insert into users(name,hash,role) values(?,?,?)",
      "admin",
      digest(password),
      "admin",
    );
  }
  if (!one("select id from products"))
    for (const [img, title, category, price, description] of catalog)
      run(
        "insert into products(title,category,description,image,price,stock,active) values(?,?,?,?,?,?,1)",
        title,
        category,
        description,
        "/goods/" + img + ".jpg",
        price * 100,
        30,
      );
});
