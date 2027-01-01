import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dismissTour, openTools } from "./browser.mjs";

// A 12 mm disc with a 3 mm border needs 18 mm, including 1 mm of colour
// outside each edge of the original image. Checking file dimensions alone
// misses a clipped disc centred in a larger transparent rectangle.
export async function checkBorderBounds(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const download = async (name) => {
    const [dl] = await Promise.all([page.waitForEvent("download"), button(name).click()]);
    return readFile(await dl.path());
  };
  try {
    await page.goto(url);
    await dismissTour(page);
    await page.reload({ waitUntil: "networkidle" });
    await openTools(page);
    await button("Cut path").click();
    await button("Try sun").click();
    const preview = page.locator(".readout");
    await preview.filter({ hasText: "1 sticker found" }).waitFor();
    const width = page.getByLabel("Whole image width in millimetres");
    for (const value of ["", "0", "-1", "0.5"]) {
      await width.fill(value);
      await width.press("Tab");
      assert.equal(await width.inputValue(), value);
      assert.equal(await width.getAttribute("aria-invalid"), "true");
      assert.ok(await page.getByRole("alert").filter({ hasText: "at least 1 mm" }).isVisible());
      const disabled = await page.locator('[data-tour="cutpath-export"] button')
        .evaluateAll((buttons) => buttons.map((b) => b.disabled));
      assert.deepEqual(disabled, Array(6).fill(true));
    }
    console.log("ok    clearing the width or entering an invalid value blocks all six exports after blur");

    await width.fill("16");
    await width.press("Tab");
    await button("3 mm").click();
    await button("Pink border").click();
    await preview.filter({ hasText: "18.0 × 18.0 mm" }).waitFor();
    await page.getByLabel("Show cut line in preview").uncheck();
    const result = page.locator(".cutpath-pair canvas").last();
    // Read the preview and downloaded files through the same pixel check.
    const inspect = async (png) => result.evaluate(async (canvas, url) => {
      if (url) {
        const img = new Image();
        img.src = url;
        await img.decode();
        canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        canvas.getContext("2d").drawImage(img, 0, 0);
      }
      const { width: w, height: h } = canvas;
      const data = canvas.getContext("2d").getImageData(0, 0, w, h).data;
      const pink = (x, y) => {
        const i = 4 * (y * w + x);
        return data[i] === 255 && data[i + 1] === 189 && data[i + 2] === 203 && data[i + 3] === 255;
      };
      const edges = [];
      for (const horizontal of [true, false]) {
        const n = horizontal ? w : h;
        const stripe = (i) => horizontal ? pink(i, h >> 1) : pink(w >> 1, i);
        for (const reverse of [false, true]) {
          let clear = 0, colour = 0;
          const at = (j) => stripe(reverse ? n - 1 - j : j);
          while (clear < n && !at(clear)) clear++;
          while (clear + colour < n && at(clear + colour)) colour++;
          edges.push({ clear, colour });
        }
      }
      return { w, h, cornerAlpha: data[3], edges };
    }, png);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const display = await inspect(null);
    for (const edge of display.edges) {
      assert.ok(edge.clear > 2, "preview leaves space outside the cut");
      assert.ok(edge.colour > display.w * 0.15, "preview shows the full 3 mm band");
    }
    const file = await download("PNG for Cricut Print Then Cut");
    const xml = (await download("SVG artwork + cut")).toString();
    const mm = Number(xml.match(/<svg[^>]*width="([\d.]+)mm"/)[1]);
    assert.ok(Math.abs(mm - 18) < 0.04);
    const pxPerMm = 1200 / 16;
    const standalone = await inspect("data:image/png;base64," + file.toString("base64"));
    const embedded = await inspect(xml.match(/<image[^>]*href="([^"]+)"/)[1]);
    assert.deepEqual(embedded, standalone);
    assert.equal(standalone.cornerAlpha, 0);
    for (const span of [standalone.w, standalone.h]) assert.ok(Math.abs(span / pxPerMm - mm) < 0.04);
    for (const { clear, colour } of standalone.edges) {
      assert.ok(clear <= 2, "border reaches the edge of the cut");
      assert.ok(Math.abs(colour / pxPerMm - 3) < 0.05, "pink band measures 3 mm");
    }
    console.log("ok    preview, PNG and combined SVG include the complete 18 mm sticker and 3 mm border");

    const [print, cut] = await Promise.all([
      page.waitForEvent("download", (d) => d.suggestedFilename().endsWith("-cricut-print.png")),
      page.waitForEvent("download", (d) => d.suggestedFilename().endsWith("-cricut-cut.svg")),
      button("Cricut — print image + cut line").click(),
    ]);
    const cutXml = await readFile(await cut.path(), "utf8");
    const cutMm = Number(cutXml.match(/<svg[^>]*width="([\d.]+)"/)[1]) * 25.4 / 72;
    assert.ok(Math.abs(cutMm - mm) < 0.01);
    const inset = await inspect("data:image/png;base64," + await readFile(await print.path(), "base64"));
    assert.ok(Math.abs(inset.w / pxPerMm - (mm - 1.5)) < 0.04);
    for (const { clear, colour } of inset.edges) {
      assert.ok(clear <= 2);
      assert.ok(Math.abs(colour / pxPerMm - 2.25) < 0.05, "paired PNG keeps the 0.75 mm inset");
    }
    console.log("ok    paired Cricut files retain the 18 mm cut and 0.75 mm print inset");

    await width.fill("1");
    await page.getByRole("slider", { name: "Border", exact: true }).press("End");
    await button("PNG for Cricut Print Then Cut").click({ timeout: 5000 });
    await page.getByRole("alert").filter({ hasText: "too large to export" }).waitFor({ timeout: 5000 });
    await width.fill("16");
    await page.getByRole("alert").waitFor({ state: "hidden" });
    console.log("ok    huge export stopped before allocation and width remains editable");
  } finally {
    await page.close();
  }
}
