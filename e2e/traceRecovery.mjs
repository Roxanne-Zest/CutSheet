import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { TOUR_SEEN_KEY } from "./browser.mjs";

// Hold the first real worker download until the controls have changed.
async function withDelayedTrace(browser, url, test) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const worker = "**/cutpath.worker-*.js";
  const gate = Promise.withResolvers();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.addInitScript((key) => {
      localStorage.setItem(key, "1");
      localStorage.setItem("cutsheet.mode", "cutpath");
    }, TOUR_SEEN_KEY);
    await page.route(worker, async (route) => {
      if (await gate.promise) await route.continue();
      else await route.abort();
    }, { times: 1 });
    await page.goto(url);
    await page.locator(".cutpath-stage").waitFor();
    const requested = page.waitForRequest(worker);
    const ready = () => page.locator(".readout").filter({ hasText: "1 sticker found" }).waitFor();
    await test({ page, button, requested, fail: gate.resolve, resume: () => gate.resolve(true), ready });
    assert.deepEqual(errors, []);
  } finally {
    gate.resolve();
    await page.close();
  }
}

export async function checkTraceRecovery(browser, url) {
  await withDelayedTrace(browser, url, async ({ page, button, requested, fail, ready }) => {
    await button("Try sun").click();
    await requested;
    // Keep the replacement trace in its debounce window until the old download fails.
    await page.clock.install({ time: new Date("2026-01-01T12:00:00Z") });
    await page.clock.pauseAt(new Date("2026-01-01T12:00:10Z"));
    await page.getByLabel("Whole image width in millimetres").fill("60");
    const failed = page.waitForEvent("requestfailed", (r) => r.url().includes("cutpath.worker-"));
    fail();
    await failed;
    await page.clock.resume();
    await ready();
    assert.equal(await page.getByRole("alert").count(), 0);
    assert.ok(await button("PDF trim guide").isEnabled());
    assert.match(await page.locator(".readout").innerText(), /49\.0 ×/);
    console.log("ok    the replacement trace recovers without a stale worker alert");
  });

  await withDelayedTrace(browser, url, async ({ page, button, requested, fail, ready }) => {
    // A transparent 750 px circle in a 1000 px image at 48 mm gives a 36 mm disc.
    const data = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = c.height = 1000;
      const ctx = c.getContext("2d");
      ctx.arc(500, 500, 375, 0, 2 * Math.PI);
      ctx.fill();
      return c.toDataURL().split(",")[1];
    });
    await page.setInputFiles('input[type="file"]', {
      name: "circle.png", mimeType: "image/png", buffer: Buffer.from(data, "base64"),
    });
    await requested;
    await button("3 mm").click();
    assert.equal(await button("3 mm").getAttribute("aria-pressed"), "true");
    fail();
    await button("Retry trace").waitFor();
    const svg = button("SVG cut lines for Cricut");
    assert.ok(await svg.isDisabled());
    await button("Retry trace").click();
    await ready();
    assert.equal(await page.getByRole("alert").count(), 0);
    assert.equal(await button("3 mm").getAttribute("aria-pressed"), "true");
    const [file] = await Promise.all([page.waitForEvent("download"), svg.click()]);
    const xml = await readFile(await file.path(), "utf8");
    const [, w, h] = xml.match(/<svg[^>]*width="([\d.]+)" height="([\d.]+)"/);
    for (const extent of [w, h]) assert.ok(Math.abs(Number(extent) * 25.4 / 72 - 42) < 0.2);
    console.log("ok    a 3 mm border selected during Auto survives retry and measures 42 mm in the SVG");
  });

  await withDelayedTrace(browser, url, async ({ page, button, requested, resume }) => {
    // At the initial 48 mm width an inset removes the three smaller stickers.
    const data = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = c.height = 750;
      const ctx = c.getContext("2d");
      for (const x of [210, 540]) for (const y of [210, 540]) {
        ctx.beginPath();
        ctx.arc(x, y, x === 210 && y === 210 ? 98 : 19, 0, 2 * Math.PI);
        ctx.fill();
      }
      return c.toDataURL().split(",")[1];
    });
    const open = () => page.setInputFiles('input[type="file"]', {
      name: "four.png", mimeType: "image/png", buffer: Buffer.from(data, "base64"),
    });
    const inset = button("Use -0.5 mm for a photo");
    const svg = button("SVG cut lines for Cricut");
    const width = page.getByLabel("Whole image width in millimetres");
    const ready = () => page.locator(".readout").filter({ hasText: /stickers? found/ }).waitFor();
    const download = async () => {
      await ready();
      assert.equal(await width.inputValue(), "180");
      const [file] = await Promise.all([page.waitForEvent("download"), svg.click()]);
      const xml = await readFile(await file.path(), "utf8");
      assert.equal(xml.match(/<path\b/g)?.length, 4);
      return xml;
    };
    await open();
    await requested;
    await inset.click();
    assert.ok(await svg.isDisabled());
    resume();
    const early = await download();
    await open();
    await ready();
    await inset.click();
    assert.equal(await download(), early);
    console.log("ok    an inset chosen during Auto preserves all four paths at the same size as a later edit");
  });

  await withDelayedTrace(browser, url, async ({ page, button, requested, ready }) => {
    // An empty worker script raises no load error. Simulate it being cached on
    // both the first request and a retry, then let the real worker through.
    await page.clock.install();
    const worker = "**/cutpath.worker-*.js*";
    const urls = [];
    await page.route(worker, (route) => {
      urls.push(route.request().url());
      if (urls.length <= 2) return route.fulfill({ status: 200, contentType: "application/javascript", body: "" });
      return route.continue();
    });
    const retry = button("Retry trace");
    for (const action of [button("Try sun"), retry]) {
      const response = page.waitForResponse(worker);
      await action.click();
      await response;
      await page.clock.fastForward(30_000);
      await retry.waitFor();
      assert.ok(await button("PDF trim guide").isDisabled());
    }
    await requested;
    await retry.click();
    await ready();
    assert.equal(new Set(urls).size, 3, "a retry must escape cached empty scripts");
    await page.clock.fastForward(30_000);
    assert.equal(await page.getByRole("alert").count(), 0);
    assert.ok(await button("PDF trim guide").isEnabled());
    console.log("ok    empty workers time out, retry with a fresh URL and stay ready after recovery");
  });
}
