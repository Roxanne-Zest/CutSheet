import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dismissTour, openTools } from "./browser.mjs";

export async function checkFit(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const download = async (name) => {
    const [file] = await Promise.all([page.waitForEvent("download"), button(name).click()]);
    return readFile(await file.path());
  };
  try {
    await page.goto(url);
    await dismissTour(page);
    await page.reload({ waitUntil: "networkidle" });
    await openTools(page);
    await button("Cut path").click();
    await button("Try sun").click();
    const readout = page.locator(".readout");
    await readout.filter({ hasText: "1 sticker found" }).waitFor();
    const width = page.getByLabel("Whole image width in millimetres");
    const trim = button("PDF trim guide");
    const marked = button("PDF with Silhouette marks");
    const alerts = page.getByRole("alert");

    // A 280 mm source produces a 214.1 mm cut. The old PDF cropped both sides.
    await width.fill("280");
    await alerts.filter({ hasText: "A4 trim guide" }).waitFor();
    await alerts.filter({ hasText: "A4 Silhouette PDF" }).waitFor();
    assert.ok(await trim.isDisabled() && await marked.isDisabled());
    const svg = await download("SVG artwork + cut");
    const mm = Number(svg.toString().match(/width="([\d.]+)mm"/)?.[1]);
    assert.ok(Math.abs(mm - 214.1) < 0.1, "SVG keeps the full size");
    assert.ok((await download("PNG for Cricut Print Then Cut")).length > 0);

    // Fit is based on the result, including its border. Only the marked
    // sheet runs out of space when the finished width lies between 180 and 186.
    await width.fill("238");
    await readout.filter({ hasText: /1 sticker found.*18[1-5]\.\d ×/ }).waitFor();
    assert.ok(await trim.isEnabled() && await marked.isDisabled());
    assert.equal(await alerts.count(), 1);
    assert.match((await download("PDF trim guide")).toString("ascii", 0, 4), /^%PDF/);

    await width.fill("40");
    await readout.filter({ hasText: "34.0 × 34.0 mm" }).waitFor();
    assert.ok(await trim.isEnabled() && await marked.isEnabled());
    assert.equal(await alerts.count(), 0);
    console.log("ok    cut PDF limits protect the edges, marks and footer without shrinking SVG or disabling PNG");
  } finally {
    await page.close();
  }
}
