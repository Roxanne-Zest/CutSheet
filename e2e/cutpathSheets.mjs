import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { TOUR_SEEN_KEY } from "./browser.mjs";

// Same-size transparent black designs used to share the previous image's mask.
async function circles(page, size, radii) {
  const data = await page.evaluate(([size, radii]) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    const centres = radii.length === 1 ? [size / 2] : [size * 0.28, size * 0.72];
    let i = 0;
    for (const x of centres) for (const y of centres) {
      ctx.beginPath();
      ctx.arc(x, y, radii[i++], 0, 2 * Math.PI);
      ctx.fill();
    }
    return canvas.toDataURL().split(",")[1];
  }, [size, radii]);
  return { name: "sheet.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}

export async function checkCutSheets(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const width = page.getByLabel("Whole image width in millimetres");
  const svg = button("SVG cut lines for Cricut");
  const open = (file) => page.setInputFiles('input[type="file"]', file);
  const ready = () => page.locator(".readout").filter({ hasText: /stickers? found/ }).waitFor();
  const check = async (paths) => {
    await ready();
    assert.equal(await width.inputValue(), paths === 1 ? "48" : "180");
    const [file] = await Promise.all([page.waitForEvent("download"), svg.click()]);
    const xml = await readFile(await file.path(), "utf8");
    assert.equal(xml.match(/<path\b/g)?.length, paths);
    return xml;
  };
  const gate = Promise.withResolvers();
  try {
    await page.addInitScript((key) => {
      localStorage.setItem(key, "1");
      localStorage.setItem("cutsheet.mode", "cutpath");
    }, TOUR_SEEN_KEY);
    await page.goto(url);
    const single = await circles(page, 500, [150]);
    const sheet = await circles(page, 500, [60, 60, 60, 60]);
    await open(single);
    const first = await check(1);
    await open(sheet);
    await check(4);
    await open(single);
    assert.equal(await check(1), first);
    console.log("ok    replacing same-size artwork in either direction exports the new cut lines");

    // At 48 mm the blade radius alone would erase all three small stickers.
    await open(await circles(page, 750, [75, 13, 13, 13]));
    const all = await check(4);
    await width.fill("48");
    await page.getByRole("alert").filter({ hasText: "3 of 4 stickers" }).waitFor();
    assert.equal(await width.inputValue(), "48", "preserve an explicit width");
    const disabled = await page.locator('[data-tour="cutpath-export"] button')
      .evaluateAll((buttons) => buttons.map((b) => b.disabled));
    assert.deepEqual(disabled, Array(6).fill(true));
    await width.fill("180");
    assert.equal(await check(4), all);
    console.log("ok    small stickers set sheet width before blade cleanup and cannot silently disappear");

    // Change target and border while the first worker download is paused.
    await page.reload();
    const worker = "**/cutpath.worker-*.js";
    await page.route(worker, async (route) => { await gate.promise; await route.continue(); }, { times: 1 });
    const manual = await circles(page, 750, [98, 19, 19, 19]);
    const requested = page.waitForRequest(worker);
    const inset = async () => {
      await button("Keep its border").click();
      await page.getByRole("slider", { name: "Border", exact: true }).press("Home");
    };
    await open(manual);
    await requested;
    await inset();
    assert.ok(await svg.isDisabled());
    gate.resolve();
    const early = await check(4);
    await open(manual);
    await ready();
    await inset();
    assert.equal(await check(4), early);
    console.log("ok    Keep its border with a 1 mm inset exports identical paths before and after tracing");
  } finally {
    gate.resolve();
    await page.close();
  }
}
