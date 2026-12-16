import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
const dir = "audit/screenshots/feedback/";
mkdirSync(dir, { recursive: true });
const b = await chromium.launch();
try {
  const p = await b.newPage();
  p.setDefaultTimeout(4500);
  const url = "http://127.0.0.1:9743/#item/1";
  const errors = [];
  p.on("pageerror", (err) => errors.push(err.message));
  let count = 0;
  await p.route("**/api/state", async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    json.reviews = Array.from({ length: count }, (_, i) => ({
      pid: 1,
      visible: 1,
      created: Date.now() - 86400000 * i,
      body: "测试长评".repeat(125),
      stars: 4,
      id: i + 1,
    }));
    await route.fulfill({ response: res, json });
  });
  await p.goto(url);
  for (const width of [320, 390, 768, 1300]) {
    const h = width === 320 ? 568 : 850;
    await p.setViewportSize({ width, height: h });
    let top;
    for (count of [0, 3, 100]) {
      await p.reload();
      await p.getByText("猜你喜欢").waitFor();
      await p.evaluate(async () => {
        await Promise.all(Array.from(document.images, (i) => i.decode()));
      });
      const btn = p.getByRole("button", { name: "查看全部评价" });
      assert.equal(await p.locator(".feedback-preview").count(), 3);
      const pos = await p
        .locator(".suggestions")
        .evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
      assert.equal(
        await p.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
      if (count === 3) top = pos;
      if (count === 100) assert.equal(pos, top);
      if (count === 0) {
        assert.equal(await p.getByText("示例评价").count(), 3);
        if ([390, 1300].includes(width)) {
          await p.screenshot({
            path: dir + "item-" + width + ".png",
            fullPage: true,
          });
          await p.evaluate(() =>
            window.scrollBy(
              0,
              document.querySelector(".feedback").getBoundingClientRect().top -
                22,
            ),
          );
          await p.screenshot({ path: dir + "preview-" + width + ".png" });
        }
      }
      await btn.click();
      const dialog = p.getByRole("dialog");
      await dialog.waitFor();
      assert.equal(await dialog.locator(".feedback-entry").count(), count || 6);
      if (!count && [390, 1300].includes(width))
        await p.screenshot({ path: dir + "all-" + width + ".png" });
      if (count === 100) {
        assert.ok(
          await p
            .locator(".feedback-scroll")
            .evaluate(
              (e) =>
                e.scrollHeight > e.clientHeight &&
                e.scrollWidth <= e.clientWidth,
            ),
        );
        await dialog.locator(".feedback-entry").last().scrollIntoViewIfNeeded();
        assert.ok(await dialog.locator(".dismiss").isVisible());
      }
      await p.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.equal(
        await p.evaluate(() =>
          document.activeElement.textContent.includes("查看全部评价"),
        ),
        true,
      );
    }
    console.log("PASS", width, "3 vs 100, recommendation top", top);
  }
  assert.deepEqual(errors, []);
} finally {
  await b.close();
}
