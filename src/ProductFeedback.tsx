/// <reference types="vite/client" />
import { useState } from "react";
import { Star, ChevronRight } from "lucide-react";
import type { Product } from "./main";
import type { Review } from "./Commerce";
import { Popup } from "./Popup";

// Local catalog previews only. No buyer, order, sales or rating record is generated.
const examples: Record<string, string[]> = {
  "方影 即时成像相机": [
    "带去朋友的生日聚会，拍完就能把合照分给大家。白边刚好够写下日期。",
    "下午在窗边拍出来的颜色很柔和，照片放进手账正合适。",
    "机身比想象中厚一点，小挎包放不下。户外拍得清楚，晚上要找亮一点的地方。",
    "第一次用就拍出了喜欢的照片，取景时多留一点边更好。",
    "周末带去野餐，草地和天空的颜色都挺自然。等照片慢慢显影也很有趣。",
    "送给妹妹做毕业礼物，她用来拍了宿舍的合照。",
  ],
  "声屿 无线耳机": [
    "每天坐地铁听播客，人声清楚。耳罩很软，戴眼镜听一小时也没觉得夹。",
    "听爵士乐的时候，低音提琴的声音很有层次。头梁调好以后走路也稳。",
    "在书房戴着挺舒服，夏天出门有点闷。希望能多配一个收纳袋。",
    "给平板配的，第一次连接很顺利。看完一部电影，耳朵也不累。",
    "米白色和桌面很搭，耳罩摸起来细腻，比照片里看着更厚实。",
  ],
  "轻迹 气垫跑鞋": [
    "绕公园慢跑了三公里，后跟落地很舒服。",
    "鞋面透气，早上跑完步直接穿去上班也合适。",
    "前掌稍窄，脚背高的话建议先试穿。",
    "浅灰色比纯白耐脏，配运动裤很好看。",
  ],
  "青野 随行保温杯": [
    "早上装的热茶，中午打开还有温度。",
    "杯身握着很舒服，放进通勤包侧袋刚好。",
    "杯口好清洗，单手拧盖稍微有点费劲。",
  ],
  "时序 皮带腕表": [
    "表盘简洁，开会时低头就能看清时间。",
    "米白表盘配深色衬衫很好看。",
    "表带刚戴偏硬，几天后就贴合手腕了。",
  ],
  "森语 双人沙发": [
    "放在小客厅靠窗的位置，两个人坐正好。",
    "布料在日光下偏墨绿，和木地板很搭。",
    "坐垫支撑不错，喜欢软一点的可以加个靠垫。",
  ],
  "远眺 运动太阳镜": [
    "骑车迎着阳光时舒服多了。",
    "鼻托很轻，戴久了也没有明显压痕。",
    "镜片颜色比预期深，阴天更喜欢浅色的。",
  ],
  "山径 复古双肩包": [
    "周末出门能装下一件外套和相机。",
    "前袋放钥匙和耳机很方便。",
    "肩带够宽，满载时调短一点背着更舒服。",
  ],
  "圆点 智能手表": [
    "抬手看步数很方便，晨跑会戴。",
    "圆形表盘配衬衣也很合适。",
    "表盘清晰，手腕细的话看起来稍大。",
  ],
  "月白 餐厅吊灯": [
    "灯光落在餐桌中间，吃饭时很温馨。",
    "白色灯罩和浅木色餐桌很搭。",
    "安装前量好高度会省事，挂低了容易挡视线。",
  ],
  "初林 休闲鞋": [
    "周末逛了一下午，鞋底弯折很自然。",
    "绿色偏柔和，配牛仔裤很好看。",
    "鞋带有点长，打双结刚好。",
  ],
  "绗缝 链条包": [
    "手机、钥匙和口红都能放进去。",
    "包型很挺，搭配深色大衣好看。",
    "链条有点分量，适合轻装出门。",
  ],
};
type Entry = { body: string; stars: number; created?: number };
function Stars({ score }: { score: number }) {
  return (
    <span
      className="feedback-stars"
      role="img"
      aria-label={score + " 星，满分 5 星"}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} aria-hidden="true" className={n <= score ? "lit" : ""} />
      ))}
    </span>
  );
}
function Card({ entry, full = false }: { entry: Entry; full?: boolean }) {
  return (
    <div className="feedback-entry">
      <div className="feedback-meta">
        <Stars score={entry.stars} />
        <span>
          {entry.created
            ? new Date(entry.created).toLocaleDateString("zh-CN")
            : "示例评价"}
        </span>
      </div>
      <p className={full ? "" : "feedback-preview"}>{entry.body}</p>
    </div>
  );
}
export function ProductFeedback({
  product,
  reviews,
}: {
  product: Product;
  reviews: Review[];
}) {
  const [open, show] = useState(false);
  const actual = reviews.filter((r) => r.pid === product.id && r.visible);
  const demo =
    (import.meta.env.DEV || import.meta.env.MODE === "demo") &&
    actual.length === 0
      ? examples[product.title] || []
      : [];
  const list: Entry[] = demo.length
    ? demo.map((body, i) => ({ body, stars: i % 3 === 2 ? 4 : 5 }))
    : actual;
  const heading = (
    <>
      商品评价 <span>· {list.length} 条</span>
    </>
  );
  return (
    <section className="feedback">
      <div className="feedback-top">
        <h2>{heading}</h2>
        {actual.length > 0 && (
          <span className="feedback-score">
            <Star />
            {(actual.reduce((a, r) => a + r.stars, 0) / actual.length).toFixed(
              1,
            )}
          </span>
        )}
        {list.length > 0 && (
          <button className="action" onClick={() => show(true)}>
            查看全部评价
            <ChevronRight />
          </button>
        )}
      </div>
      {list.length === 0 ? (
        <p>暂无评价</p>
      ) : (
        <div className="feedback-grid">
          {list.slice(0, 3).map((entry, i) => (
            <Card key={i} entry={entry} />
          ))}
        </div>
      )}
      {open && (
        <Popup
          label="全部评价"
          styleName="feedback-dialog"
          close={() => show(false)}
        >
          <div className="feedback-heading">
            <h2>{heading}</h2>
            <p>{product.title}</p>
          </div>
          <div className="feedback-scroll" tabIndex={0}>
            {list.map((entry, i) => (
              <Card key={i} entry={entry} full />
            ))}
          </div>
        </Popup>
      )}
    </section>
  );
}
