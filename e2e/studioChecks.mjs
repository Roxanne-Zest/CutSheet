import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { openTools } from "./browser.mjs";

/** Continue the smoke test with its saved, two-page journal still open. */
export async function checkStudio(page, out) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const capture = (name) => page.screenshot({ path: join(out, name + ".png") });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await click("Arrange");
  await click("Project options");
  await page.getByLabel("Project name").fill("Holiday journal");
  await click("Done");
  const title = await button("Project options").textContent();
  const original = await page.locator(".chip img").evaluateAll((imgs) => imgs.map((img) => img.alt));
  assert.equal(original.length, 4);
  await click("Project options");
  await click("Try the Amalfi Coast sample");
  await page.waitForSelector(".journal-book[data-sample] .jb-leaf .slot canvas");
  await page.waitForFunction(() => document.querySelectorAll(".strip-item .slot canvas").length === 12);
  await capture("journal");
  assert.equal(await page.locator(".chip").count(), 12);

  const firstPage = page.getByLabel("Journal page 1", { exact: true });
  const secondPage = page.getByLabel("Journal page 2", { exact: true });
  // Wait for the canvas effects to paint the re-fitted crops after a swap.
  const fingerprint = async () => {
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    return page.locator(".strip-item canvas").evaluateAll((nodes) =>
      nodes.map((canvas) => canvas.toDataURL()));
  };
  await click("Arrange a trip");
  await click("Entire photo collection (12)");
  await page.getByLabel("Photo order").selectOption("reverse");
  await page.getByText("Harbour lights", { exact: true }).waitFor();
  await page.getByLabel("Photo order").selectOption("keep");
  await page.getByText("Positano", { exact: true }).waitFor();
  await page.getByRole("dialog").getByRole("button", {name:"Close", exact:true}).click();
  const before = await fingerprint();
  await firstPage.locator(".slot").first().click();
  await click("Swap");
  await secondPage.locator(".slot").first().click();
  await page.locator(".studio-instruction").waitFor({ state: "hidden" });
  const swapped = await fingerprint();
  assert.ok(before[0] !== swapped[0], "first photo changed");
  assert.ok(before[1] !== swapped[1], "second photo changed");
  await click("Undo");
  assert.ok((await fingerprint()).every((data, i) => data === before[i]), "undo restores all crops");
  await click("Redo");
  assert.ok((await fingerprint()).every((data, i) => data === swapped[i]), "redo restores the swap");
  await click("Undo");

  await click("All pages");
  await click("Move page 1 later");
  assert.equal(await firstPage.locator(".slot").count(), 4);
  await click("Undo");
  assert.equal(await firstPage.locator(".slot").count(), 1);
  await click("Book view");
  console.log("ok    swap between pages, reorder pages, undo and redo");

  await click("Print sheets");
  const usage = () => page.locator(".print-usage strong").innerText();
  assert.equal(await usage(), "12 prints · 1 A4 sheet");
  await click("Scissors");
  assert.equal(await usage(), "12 prints · 2 A4 sheets");
  await click("Next sheet");
  await page.getByLabel("A4 sheet 2", { exact: true }).waitFor();
  await click("Save 1 sheet with shared cuts");
  assert.equal(await usage(), "12 prints · 1 A4 sheet");
  await page.waitForSelector(".sheet-photo canvas");
  assert.equal(await page.locator(".sheet-photo").count(), 12);
  await capture("print");
  await page.locator(".sheet-photo").first().click();
  await click("Edit in journal");
  await page.waitForSelector(".studio-inspector");
  await click("Print sheets");
  await click("Print PDF");
  await page.getByRole("dialog", { name: "Before you print" }).waitFor();
  const [download] = await Promise.all([page.waitForEvent("download"), click("Download PDF")]);
  const pdf = await PDFDocument.load(await readFile(await download.path()));
  const last = pdf.getPageCount();
  await page.getByText(`Print page ${last} on photo paper at 100%`, { exact: false }).waitFor();
  await click("Dismiss");
  await click("Cut guide");
  await page.getByText("Sheet 1 of 1 · Step 1 of 6").waitFor();
  await click("Next");
  await page.getByText("Separate strip 1", { exact: true }).waitFor();
  await capture("cut");
  for (let i = 2; i < 6; i++) await click("Next");
  await click("Finish");
  await page.waitForSelector(".journal-book");
  console.log("ok    actual sheet savings, PDF paper range and all six cutting steps");

  await page.setViewportSize({ width: 390, height: 844 });
  await capture("mobile");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await click("Exit sample");
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.waitForSelector(".journal-book:not([data-sample]) .slot canvas");
  assert.equal(await button("Project options").textContent(), title);
  assert.equal(await page.locator(".strip-item").count(), 2);
  assert.deepEqual(await page.locator(".chip img").evaluateAll((imgs) => imgs.map((img) => img.alt)), original);
  console.log("ok    reopening the saved project restores its original pages and photos");

  await openTools(page);
  await click("Sheet sizer");
  await click("Try sample sheet");
  await page.locator(".report").filter({ hasText: "measured 300 px → 25 mm" }).waitFor();
  await click("12 mm");
  const measured = page.locator(".report").filter({ hasText: "Sheet prints at 48 x 64 mm" });
  await measured.waitFor();
  await click("Cut path");
  for (const design of ["lemon", "sun"]) {
    await click("Try " + design);
    await page.getByText("Sample-" + design + ".png", { exact: true }).waitFor();
    await page.locator(".readout").filter({ hasText: "1 sticker found" }).waitFor();
  }
  await click("Pink border");
  assert.equal(await button("Pink border").getAttribute("aria-pressed"), "true");
  await page.getByLabel("Show cut line in preview").uncheck();
  await click("Sheet sizer");
  await measured.waitFor();
  await click("Journal");
  assert.equal(await page.locator(".strip-item").count(), 2);
  console.log("ok    actual sticker samples, measurement and tool switching preserve work");

  const filled = await page.locator(".strip-item .slot canvas").count();
  const shared = await page.locator(".chip .placed-check").count();
  assert.ok(shared > 0);
  await click("Project options");
  await click("New project");
  await click("Photos");
  await click("Clear photos");
  await click("Remove all 4");
  await page.getByText("Photos used in other journals were kept in the tray.").waitFor();
  await click("Dismiss");
  assert.equal(await page.locator(".chip").count(), shared);
  await click("Project options");
  await click("Holiday journal · 2 pages");
  await page.waitForSelector(".strip-item .slot canvas");
  assert.equal(await page.locator(".strip-item .slot canvas").count(), filled);
  assert.deepEqual(errors, []);
  console.log("ok    a new project cannot clear photos placed in a different journal");
}
