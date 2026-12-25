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
      await gate.promise;
      await route.abort();
    }, { times: 1 });
    await page.goto(url);
    await page.locator(".cutpath-stage").waitFor();
    const requested = page.waitForRequest(worker);
    const ready = () => page.locator(".readout").filter({ hasText: "1 sticker found" }).waitFor();
    await test({ page, button, requested, fail: gate.resolve, ready });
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
}
