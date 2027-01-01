import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dismissTour, openTools } from "./browser.mjs";

/** Uses the real worker and artwork. Hold one reply to reproduce a late trace. */
export async function checkStickerFixes(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const focused = (locator) => locator.evaluate((el) => el === document.activeElement);
  try {
    await page.addInitScript(() => {
      window.Worker = class extends Worker {
        constructor(...args) {
          super(...args);
          this.addEventListener("message", (event) => {
            if (!window.holdTrace || !event.data?.polys) return;
            window.holdTrace = false;
            event.stopImmediatePropagation();
            window.releaseTrace = () => this.dispatchEvent(new MessageEvent("message", { data: event.data }));
          });
        }
      };
    });
    await page.goto(url, { waitUntil: "networkidle" });
    await dismissTour(page);
    await page.reload({ waitUntil: "networkidle" });

    await openTools(page);
    await button("Sheet sizer").click();
    await button("Try sample sheet").click();
    const canvas = page.locator(".measure-canvas");
    const pixels = page.getByLabel("Distance in pixels");
    await canvas.focus();
    await page.keyboard.press("Tab");
    assert.ok(await focused(button("Select endpoint A")), "Tab leaves the canvas");
    await page.keyboard.press("Shift+Tab");
    assert.ok(await focused(canvas));
    await page.keyboard.press("Shift+Tab");
    assert.ok(!(await focused(canvas)), "Shift+Tab leaves the canvas");
    for (const [end, expected] of [["A", "299"], ["B", "300"]]) {
      await button(`Select endpoint ${end}`).press("Enter");
      assert.ok(await focused(canvas));
      await page.keyboard.press("ArrowRight");
      assert.equal(await pixels.inputValue(), expected);
    }
    await pixels.fill("250");
    await page.getByText("Sheet prints at 120 x 160 mm").waitFor();
    await pixels.fill("1201");
    assert.equal(await pixels.getAttribute("aria-invalid"), "true");
    assert.ok(!(await button("Download PDF at true size").isVisible()));
    await pixels.fill("1200");
    for (const [end, key] of [["B", "ArrowRight"], ["A", "ArrowLeft"]]) {
      await button(`Select endpoint ${end}`).press("Enter");
      await page.keyboard.press(key);
      await page.keyboard.press("Shift+" + key);
      assert.equal(await pixels.inputValue(), "1200");
    }
    await button("12 mm").click();
    await button("Restore sample").click();
    await page.getByText("measured 300 px → 25 mm").waitFor();
    assert.equal(await pixels.inputValue(), "300");
    console.log("ok    keyboard endpoints, pixel distance and sample reset");

    await page.getByLabel("Real size of the measured feature, in millimetres").fill("60");
    await button("Download cropped centre").waitFor();
    assert.ok(await page.getByText(/Only the centre will print/).isVisible());
    await button("Scale to fit").click();
    await page.getByText("Sticker prints at 48.5 mm instead of 60 mm").waitFor();
    await page.getByText("Sheet prints at 194 x 258.7 mm").waitFor();
    assert.ok(await button("Download scaled PDF").isVisible());
    assert.ok(!(await button("Download PDF at true size").isVisible()));
    console.log("ok    endpoints stop at both edges, scaled readout and download agree");

    await button("Cut path").click();
    await button("Try sun").click();
    const preview = (size) => page.locator(".readout").filter({ hasText: `${size} ×` }).waitFor();
    const svg = button("SVG cut lines for Cricut");
    await page.locator(".readout").filter({ hasText: "1 sticker found" }).waitFor();
    assert.equal(await page.getByLabel("Whole image width in millimetres").inputValue(), "40");
    await button("0 mm").click();
    await preview("30.0");
    await button("Pink border").click();
    await button("Add a 1 mm border").click();
    await preview("32.0");
    assert.equal(await button("Pink border").getAttribute("aria-pressed"), "true");
    console.log("ok    zero-width colour prompt and finished size");

    // Assert the disabled state before a debounce timer or worker can run.
    const change = async (name) => {
      const disabled = await button(name).evaluate(async (el) => {
        el.click();
        await Promise.resolve();
        return [...document.querySelectorAll('[data-tour="cutpath-export"] button')].map((b) => b.disabled);
      });
      assert.deepEqual(disabled, Array(6).fill(true), `${name} invalidates every export immediately`);
    };
    const checkWidth = async (expected) => {
      const [download] = await Promise.all([page.waitForEvent("download"), svg.click()]);
      const xml = await readFile(await download.path(), "utf8");
      const mm = Number(xml.match(/<svg[^>]*width="([\d.]+)"/)?.[1]) * 25.4 / 72;
      assert.ok(Math.abs(mm - expected) < 0.1, `expected ${expected} mm, exported ${mm} mm`);
    };
    await button("0 mm").click();
    await preview("30.0");
    await change("3 mm");
    await checkWidth(36);
    await change("0 mm");
    await checkWidth(30);
    await page.evaluate(() => { window.holdTrace = true; });
    await change("1 mm");
    await page.waitForFunction(() => !!window.releaseTrace);
    await change("3 mm");
    await page.evaluate(() => window.releaseTrace());
    await checkWidth(36);
    await change("Try lemon");
    await page.locator(".readout").filter({ hasText: "1 sticker found" }).waitFor();
    assert.ok(await svg.isEnabled());
    console.log("ok    all six exports wait for matching artwork and border, including a late trace");
  } finally {
    await page.close();
  }
}
