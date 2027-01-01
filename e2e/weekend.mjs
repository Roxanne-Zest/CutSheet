import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { photoSizes } from "./frames.mjs";

/** Exercise the new two-page sample without installing any demo data. */
export async function checkWeekend(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1180, height: 820 } });
  const button = name => page.getByRole("button", { name, exact: true });
  const click = name => button(name).click();
  // Opening and closing the inspector resizes the book asynchronously.
  // Compare the fixed-size page thumbnail, which uses the same crop renderer.
  const thumbnail = page.locator(".jb-strip canvas").first();
  const pixels = () => thumbnail.evaluate(c => c.toDataURL());
  const expectPixels = data => page.waitForFunction(expected =>
    document.querySelector(".jb-strip canvas").toDataURL() === expected, data);
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  try {
    await page.goto(new URL("/?open=weekend", url).href);
    await page.locator(".jb-leaf canvas").nth(3).waitFor();
    await page.locator(".jb-leaf .notes").waitFor();
    assert.ok(await fits());
    assert.equal(await page.locator(".jb-leaf .resize-handle").count(), 4);
    assert.equal(await page.locator(".topbar .studio-nav button[aria-current]").innerText(), "Arrange");
    await click("Tools");
    await page.keyboard.press("Escape");
    assert.equal(await button("Tools").getAttribute("aria-expanded"), "false");
    await click("Crop and edit photo");
    await page.getByLabel("Zoom", { exact: true }).waitFor();
    await click("Crop and edit photo");
    const original = await pixels();
    await click("Rotate clockwise");
    await page.waitForFunction(before => document.querySelector(".jb-strip canvas").toDataURL() !== before, original);
    const rotated = await pixels();
    await click("Undo");
    await expectPixels(original);
    await click("Redo");
    await expectPixels(rotated);
    await click("Undo");
    await expectPixels(original);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator(".jb-focus").waitFor();
    await click("Select page 2");
    await page.locator(".jb-focus .notes").waitFor();
    await click("Show facing pages");
    await page.locator(".jb-cover canvas").nth(3).waitFor();
    assert.ok(await fits());
    await page.setViewportSize({ width: 320, height: 568 });
    assert.ok(await fits());

    await page.setViewportSize({ width: 1024, height: 768 });
    await click("Print preview");
    assert.equal(await page.locator(".print-usage strong").innerText(), "4 prints · 1 A4 sheet");
    await click("Print PDF");
    const [download] = await Promise.all([page.waitForEvent("download"), click("Download PDF")]);
    const pdf = await PDFDocument.load(await readFile(await download.path()));
    assert.equal(pdf.getPageCount(), 3);
    const sizes = photoSizes(pdf, pdf.getPages().at(-1)).map(pair => pair.sort((a, b) => a - b).join("x"));
    assert.deepEqual(sizes.sort(), ["107x128", "68x86", "71x128", "94x128"]);
    await click("Dismiss");
    await click("Cut guide");
    await button("Next").waitFor();
    await page.reload();
    await button("Choose photos").waitFor();
    assert.equal(await page.locator(".chip").count(), 0);
    console.log("ok    two-page sample, crop tools, phone views, four measured photos, cut guide and clean reload");
  } finally {
    await page.close();
  }
}
