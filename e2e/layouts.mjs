import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PDFDocument, PDFName } from "pdf-lib";
import { TOUR_SEEN_KEY } from "./browser.mjs";

// Measure the rendered Standard TN page, independently of the template data.
const boxes = (leaf, selector) => leaf.evaluate((node, selector) => {
  const paper = node.querySelector(".spread").getBoundingClientRect();
  const mm = (px) => Math.round(px * 110 / paper.width * 10) / 10;
  return Array.from(node.querySelectorAll(selector)).filter((part) =>
    part.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })).map((part) => {
    const rect = part.getBoundingClientRect();
    return { x: mm(rect.x - paper.x), y: mm(rect.y - paper.y), w: mm(rect.width), h: mm(rect.height) };
  });
}, selector);

export async function checkLayouts(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const first = page.getByLabel("Journal page 1", { exact: true });
  const second = page.getByLabel("Journal page 2", { exact: true });
  const pages = page.locator(".jb-strip .strip-item");
  const checkPages = async () => {
    assert.deepEqual(await pages.evaluateAll((items) =>
      items.map((item) => item.querySelectorAll(".slot canvas").length)), [1, 4, 6, 1]);
  };
  const photos = (index) => pages.nth(index).evaluate(async (item) => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return Array.from(item.querySelectorAll("canvas"), (canvas) => canvas.toDataURL());
  });
  const change = async (name) => {
    assert.equal(await button("Change layout").getAttribute("aria-pressed"), "true");
    await click(name);
    await checkPages();
  };

  try {
    await page.addInitScript((key) => {
      localStorage.setItem(key, "1");
      localStorage.setItem("cutsheet.mode", "journal");
    }, TOUR_SEEN_KEY);
    await page.goto(url);
    await click("Try the Amalfi Coast sample");
    await page.waitForFunction(() => document.querySelectorAll(".strip-item .slot canvas").length === 12);
    assert.equal(await button("Layouts").getAttribute("aria-pressed"), "true");
    assert.equal(await button("Add spread").getAttribute("aria-pressed"), "false");
    const original = await photos(0);
    await change("Hero at bottom");
    assert.deepEqual(await boxes(first, ".slot"), [{ x: 8, y: 108, w: 94, h: 94 }]);
    assert.deepEqual(await photos(0), original, "moving the hero keeps the same photo");
    await change("Full page · 80%");
    assert.deepEqual(await boxes(first, ".slot"), [{ x: 11, y: 21, w: 88, h: 168 }]);

    const bands = () => boxes(first, ".decoration-guide.washi");
    await change("7 mm washi");
    assert.deepEqual((await bands()).map(({ w, h }) => [w, h]), [[94, 7]]);
    await change("12 mm washi");
    assert.deepEqual((await bands()).map(({ w, h }) => [w, h]), [[12, 194]]);
    await change("Sticker spaces");
    assert.deepEqual((await bands()).map(({ w, h }) => [w, h]), [[94, 7]]);
    const stickers = await boxes(first, ".decoration-guide.sticker");
    assert.deepEqual(stickers.map(({ w, h }) => [w, h]), [[28, 28], [28, 28]]);
    console.log("ok    changing the open page preserves photos and shows accurately sized layout guides");

    await click("Photos");
    assert.equal(await button("Photos").getAttribute("aria-pressed"), "true");
    await click("Select page 2");
    await page.locator(".studio-layouts").waitFor();
    assert.equal(await button("Layouts").getAttribute("aria-pressed"), "true");
    const filmstrip = await photos(1);
    await change("3 above hero");
    const [hero, ...top] = (await boxes(second, ".slot.filled")).sort((a, b) => b.w - a.w);
    assert.equal(top.length, 3);
    assert.ok(top.every((slot) => slot.y + slot.h <= hero.y));
    await click("Undo");
    assert.deepEqual(await photos(1), filmstrip);
    await change("Hero at bottom");
    const confirm = page.locator(".studio-layouts .confirm");
    assert.match(await confirm.innerText(), /3 photos would be removed/);
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await checkPages();
    assert.deepEqual(await photos(1), filmstrip);

    await click("Print sheets");
    const usage = await page.locator(".print-usage strong").innerText();
    assert.match(usage, /^12 prints · \d+ A4/);
    const count = Number(usage.match(/(\d+) A4/)[1]);
    await click("Print PDF");
    const [file] = await Promise.all([page.waitForEvent("download"), click("Download PDF")]);
    const doc = await PDFDocument.load(await readFile(await file.path()));
    const images = doc.getPages().slice(-count).reduce((sum, sheet) =>
      sum + sheet.node.Resources().lookup(PDFName.of("XObject")).keys().length, 0);
    assert.equal(images, 12, "decoration guides must never become photo prints");
    console.log("ok    page selection, Undo and Cancel preserve all 12 prints through PDF export");

    await click("Arrange");
    await click("Select page 2");
    await click("Add spread");
    const slots = second.locator(".slot");
    await slots.first().click();
    await click("Done");
    await change("3 above hero");
    assert.equal(await pages.count(), 4, "editing the selected page must leave Add spread");

    // Move the one photo that would survive the change into an empty slot.
    await slots.last().click();
    await click("Clear slot");
    await click("Full page · 80%");
    assert.match(await confirm.innerText(), /2 photos would be removed/);
    await slots.first().click();
    await click("Swap");
    await slots.last().click();
    assert.equal(await confirm.count(), 0, "a previous confirmation cannot apply to the new arrangement");
    await click("Full page · 80%");
    assert.match(await confirm.innerText(), /3 photos would be removed/);
    await confirm.getByRole("button", { name: "Cancel" }).click();
    assert.equal(await second.locator(".slot canvas").count(), 3);
    console.log("ok    editing the current page exits Add spread and invalidates stale removal warnings");
  } finally {
    await page.close();
  }
}
