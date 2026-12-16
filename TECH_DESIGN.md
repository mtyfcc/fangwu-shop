# 技术方案
## 商城扩展
沿用 B 路线处理交易，E 路线使用支付宝官方 Node SDK 和沙箱网关。详见 database.md。所有写接口沿用会话与错误规范，用户只能操作本人订单。结算选择 couponId 并确认 discount 分，服务端重新校验。原请求重放必须匹配优惠券。免付订单直接进入待发货。
- /api/coupon 新建或启停，/api/claim 领取。/api/state 返回可用券、本人领取状态、销量、评价和订单物流。
- /api/pay 请求沙箱二维码，/api/sync 核实支付，/api/alipay/notify 接收验签通知。/api/cancel 取消未付款订单。外部调用在事务外，写入前重查状态。无配置拒绝支付。
- /api/ship 收取订单号、快递公司和运单号，/api/progress 追加物流阶段及说明，/api/receive 买家确认收货。/api/review 提交本单商品评价，/api/moderate 管理可见性。
- 验收需覆盖重复领券、支付冲突、发货权限、评价前置条件、手机与桌面、原有 33 项审查。签名测试用临时 RSA 密钥，不向真实用户收费。

## 基础能力
B 路线，先保交易一致性。Node 24 内置 SQLite 支持本机多会话和事务，Express 5 统一错误处理，React + TypeScript + Vite 共用 /api。表见 database.md。
- GET /api/state 返回角色可见商品、本人购物车、地址与订单快照，管理员读全店订单。首页筛选只影响显示。商品详情、购物车、结算、地址簿、订单、管理用 hash 导航。
- POST /api/register、login 接受 name/password，scrypt 加盐，轮换 HttpOnly 会话，事务合并游客车，同品相加超限拒绝并保留原车。logout 销毁会话。
- POST /api/cart 在写事务内按 id 和 delta 加减，qty 绝对赋值须携带 expectedQty（默认 0，即新增）。明确 remove 才删除。调低库存后允许逐步减少，仍超库存时禁止加量和下单。地址 address 接受可选 id 和收货字段或删除指令，按账号校验。product 仅管理员，可选 id 更新，校验 version 防止旧库存覆盖。
- POST /api/order 接受 addressId、页面显示的 address（recipient、phone、location）、items [{id,qty,price}]、key。BEGIN IMMEDIATE 串行写，按服务端地址、购物车和商品复核，条件更新库存，生成时间加随机订单号，写快照、清购物车。任一步失败全部回滚。同账号同 key 重试比对已存地址 ID、地址内容、商品、数量及价格，完全相同才返回原单号，否则 409。地址信息过期时刷新并要求重新确认。
- server/app.mjs 最后中间件响应 {error}，400 参数，401 未登录，403 权限，404 缺失，409 冲突，500 异常。客户端保留表单并提示。
- npm ci 后 npm run dev，本机 127.0.0.1:9743，Vite HMR 代理到 4174，nodemon 仅监听 server。npm run build 后 npm start 单端口 4174。npm test 在隔离库并发、故障注入，浏览器另测加购到订单、刷新、手机布局。

## 支付确认补充

v3 以 orders.payUntil 持久化 15 分钟付款码加 1 分钟保护。首次明确拒绝恢复未发起状态，后续拒绝保留旧保护期。超时后保留订单并查单。取消必须核对订单状态，保护期后查无交易时还需核对请求期间付款码未更新。配置及验证边界见 docs/ALIPAY.md。

订单详情读取 payUntil。本人待支付、已发起且沙箱可用时，首次查询延时 3 秒，前两分钟每次响应后等 4 秒，其后等 10 秒，异常时退避至最多 30 秒。二维码到期隐藏，保护期结束停止连续查询。切换页面清理定时器和请求，后台标签暂停，恢复可见或联网立即检查。浏览器保留手动查询。同一服务进程合并同一买家同一订单的并发查单。状态冲突或支付完成时重读服务端快照。
