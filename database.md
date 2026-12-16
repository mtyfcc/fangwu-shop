# SQLite 升级设计
v3 在 v2 的 orders 增加可空整数 payUntil，记录付款码保护期截止毫秒。重试时核对当前保护期，避免过时的查询取消新付款。未发起过支付或首次预创建被明确拒绝的订单可以直接取消。已发起交易须确认交易关闭，或在付款码失效并留出缓冲后经签名查单确认交易不存在，才可释放库存与优惠券。该字段不触发自动取消。
v2 迁移采用 SQLite 独占写事务重建 orders 并按同名字段保留旧单。旧订单明细保持外键。PRAGMA user_version=2 标记完成。升级前保留 SQLite 快照，在副本内核对完整性和旧订单；失败回滚，停服后可用升级前快照及代码在独立目录恢复。下方 v1 约束以本节修改为准。新增字段均为必填整数，除特别说明外无默认值。
- orders.status 文字限待支付、待发货、待收货、已完成、已取消。total 为优惠后实付分。discount 默认 0，coupon 可空外键 coupons.id。paid 时间毫秒、trade 文字唯一支付宝交易号、carrier 文字快递公司、tracking 文字单号均可空。started 为是否已发起支付，默认 0。原有行按默认值保留。
- coupons 券模板 id 自增 PK，name 文字，kind 文字 fixed/rate，threshold 门槛分，value 减免分或实际支付百分数，expires 截止毫秒，quota 总数，active 默认 1。
- wallet 持券 uid、coupon 联合主键分别引用 users、coupons。usedBy 可空唯一文字外键 orders.number。每人每种限领一次，创建订单占用，取消释放，过期后不可再用。
- logistics 运单事件 id 自增 PK，number 订单外键文字，stage 阶段文字，note 说明文字，created 毫秒。按事件 id 排序，发货后允许商家补充进度，收货后封存。
- reviews 订单评价 id 自增 PK，number 订单号文字和 pid 商品号为 lines 联合外键，组合唯一。stars 1 至 5，body 文字，created 毫秒，visible 默认 1。只允许本人已完成订单，每行一次。评分和销量从可见评价与已支付未取消的明细计算。
- 推荐使用当前浏览器最近浏览的商品编号及本账号已买商品的分类，访客与账号分开。支付回调核验签名、应用、卖家、金额和单号后只转换一次。订单未向网关发起时可直接取消，否则需先确认网关已关单。库存和券同事务恢复一次。

# SQLite 首版
除注明外字段必填，无隐式默认。id 为自增整数 PK。其他数字为 INTEGER，文字为 TEXT。
- users 用户 id，name 账号唯一，hash 盐及密文，role 为 buyer/admin。
- sessions 会话 token 文字 PK，uid 可空外键 users，expires 毫秒时间戳。游客以 token 区分。
- products 商品 id，title、category、description、image 路径均为文字，price 分 0..99999999，stock 件 0..999999，active 0/1，version 初值 1。编辑和扣减递增版本。
- cart 购物车 owner 文字（u+用户号或 g+会话）、pid 商品外键联合 PK，qty 1..999。合并成功删除游客项，件数和金额实时汇总。
- addresses 地址 id，uid 用户外键，recipient、phone、location 文字，归属索引。
- orders 订单 number 文字 PK，uid 用户外键与 request 文字联合唯一，created 毫秒，status 固定待支付，address 收货快照 JSON 文字（新订单含 id、recipient、phone、location，旧订单无 id 仍可查看，旧请求无法确认地址身份则拒绝复用），total 分非负。
- lines 明细 number 订单外键、pid 商品外键联合 PK，title、image 文字，price 非负分，qty 正整数。按单号读取，与购物车无引用。
创建订单与扣减、清车在同一写事务中完成。最后一件只允许一单成功，重复同 key 不再扣减。
