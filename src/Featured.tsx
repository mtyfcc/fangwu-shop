import { useEffect, useState } from "react";
import {
  AudioLines,
  Footprints,
  Watch,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
} from "lucide-react";

const picks = [
  {
    id: 5,
    image: 0,
    icon: AudioLines,
    text: "柔软包耳，沉浸每一首歌",
    banner: "feature",
  },
  {
    id: 2,
    image: 21,
    icon: Footprints,
    text: "轻盈缓震，跑出自己的节奏",
    banner: "running",
  },
  {
    id: 4,
    image: 17,
    icon: Watch,
    text: "皮革表带，搭配简约刻度",
    banner: "timepiece",
  },
];

type Product = { id: number; image: string; title: string; stock: number };

export function Featured({ products }: { products: Product[] }) {
  const slides = picks.flatMap((pick) => {
    const item = products.find(
      (p) =>
        p.id === pick.id &&
        p.stock > 0 &&
        p.image === "/goods/" + pick.image + ".jpg",
    );
    return item ? [{ ...pick, title: item.title }] : [];
  });
  const [index, change] = useState(0);
  const [direction, way] = useState(1);
  const [paused, pause] = useState(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [hover, setHover] = useState(false);
  const [focused, focus] = useState(false);
  const [hidden, hide] = useState(document.hidden);
  const length = slides.length;
  const active = index % Math.max(length, 1);
  const playing = length > 1 && !paused && !hover && !focused && !hidden;
  useEffect(() => {
    const visibility = () => hide(document.hidden);
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, []);
  useEffect(() => {
    if (!playing) return;
    const id = window.setTimeout(() => {
      way(1);
      change((active + 1) % length);
    }, 5000);
    return () => clearTimeout(id);
  }, [active, length, playing]);
  if (!length) return null;
  function move(by: number) {
    way(by);
    change((active + by + length) % length);
  }
  const current = slides[active];
  return (
    <section
      className="showcase"
      aria-label="本周精选"
      aria-roledescription="轮播"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={(e) => focus(e.target.matches(":focus-visible"))}
      onBlur={() => focus(false)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          move(e.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      {length > 1 && (
        <div className="controls">
          <button
            type="button"
            className="previous"
            onClick={() => move(-1)}
            title="上一件商品"
            aria-label="上一件商品"
          >
            <ChevronLeft />
          </button>
          <button
            type="button"
            className="next"
            onClick={() => move(1)}
            title="下一件商品"
            aria-label="下一件商品"
          >
            <ChevronRight />
          </button>
          <div className="indicators">
            {slides.map((slide, i) => (
              <button
                key={slide.id}
                type="button"
                aria-label={"展示" + slide.title}
                aria-current={i === active}
                onClick={() => move(i - active)}
              >
                <span />
              </button>
            ))}
            <button
              className="playback"
              type="button"
              onClick={() => {
                pause(!paused);
                focus(false);
                setHover(false);
              }}
              title={paused ? "继续轮播" : "暂停轮播"}
              aria-label={paused ? "继续轮播" : "暂停轮播"}
            >
              {paused ? <Play /> : <Pause />}
            </button>
          </div>
        </div>
      )}
      <div aria-live={playing ? "off" : "polite"} aria-atomic="true">
        <div
          className={"hero " + (direction > 0 ? "forward" : "backward")}
          key={current.id}
          style={{
            backgroundImage:
              "url(" +
              import.meta.env.BASE_URL +
              "goods/" +
              current.banner +
              ".jpg)",
          }}
        >
          <div>
            <strong>
              <current.icon />
              本周精选
            </strong>
            <h1>{current.title}</h1>
            <p>{current.text}</p>
            <a className="dark" href={"#item/" + current.id}>
              查看详情 <ArrowRight />
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
