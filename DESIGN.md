# 方物商店
第二轮按商品区分轮播背景。耳机亮黄，跑鞋天蓝，腕表珊瑚色。三张沿用同一标题、文案和按钮布局，保留原商品和光影。仅更新首页 running.jpg 和 timepiece.jpg。
首轮评审后，深蓝 #1057bd 表示文字操作，登录与注册的切换链接加下划线。红 #b23127 表示删除和下架，赭色 #975509 标记待支付。主按钮保留黑底白字。复查中文、Lucide 图标、真实商品图与四列及双列布局。
耳机、跑鞋和腕表轮播间隔 5 秒，支持手动切换、暂停，减少动态时默认暂停。示例图按主体重取景，新增商品图片居中完整显示。手机空搜索页加大图标并下移内容。
采用 frontend-design。主任务为搜索、按类浏览、查看商品、加购、确认真实库存与成交价。交易区保留库存冲突、缺货禁用、确认、失败、空车和登录后返回。
布局草案 [标志 导航 | 搜索 账号 车] / [主推商品整幅摄影] / [商品分类 | 排序] / [四列货架]。放弃大幅品牌标语，缩短主图让价格与加购更早可见。移动改为搜索独占一排，两列商品，结算单列。管理页改为紧凑行。
纸白 #fff，墨黑 #181916，灰 #62645f，灰底 #f5f6f5，柠檬黄 #ffda36。中文雅黑及苹方，数字 Arial，正文 15/1.6，展示标题 46，手机 24。交互用 Lucide 线图标。以实际示例商品摄影做选品，未套用外部站点。图片仅为本地样品，上线前应替换为商家自己的商品图并核查许可与商标。摄影原图见下。
- 6 https://images.unsplash.com/photo-1526170375885-4d8ecf77b99f
- 21 https://images.unsplash.com/photo-1600185365926-3a2ce3cdb9eb
- 15 https://images.unsplash.com/photo-1602143407151-7111542de6e8
- 17 https://images.unsplash.com/photo-1542496658-e33a6d0d50f6
- 0 https://images.unsplash.com/photo-1505740420928-5e560c06d30e
- 23 https://images.unsplash.com/photo-1555041469-a586c61ea9bc
- 18 https://images.unsplash.com/photo-1572635196237-14b3f281503f
- 7 https://images.unsplash.com/photo-1547949003-9792a18a2601
- 2 https://images.unsplash.com/photo-1523275335684-37898b6baf30
- 9 https://images.unsplash.com/photo-1513506003901-1e6a229e2d15
- 20 https://images.unsplash.com/photo-1560343090-f0409e92791a
- 12 https://images.unsplash.com/photo-1548036328-c9fa89d128fa

## 扩展页面

沿用原商城视觉。商品区增加价格、销量与清空筛选，推荐置于商品列表与详情下方。深蓝文字用于领券、查询、评价管理等操作。优惠券区分待支付占用和已使用。物流以时间顺序展示，最新节点用绿色并保留文字。商家页顶部展示已付金额、销量和待发货数量。桌面及手机截图见 audit/EXTENSION.md。
