import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PDFDocument } from "pdf-lib";
import { TOUR_SEEN_KEY } from "./browser.mjs";
import { photoSizes } from "./frames.mjs";

export async function checkPaper(browser, url) {
  const desktop = { width: 1440, height: 960 };
  const page = await browser.newPage({ viewport: desktop });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const paper = page.getByRole("combobox", { name: "Paper size", exact: true });
  const sheet = page.locator(".print-desk .studio-sheet");
  const review = page.getByRole("dialog", { name: "Before you print" });
  try {
    await page.addInitScript((key) => {
      localStorage.setItem(key, "1");
      localStorage.setItem("cutsheet.mode", "journal");
    }, TOUR_SEEN_KEY);
    await page.goto(url);
    await click("Four grid");
    await page.setInputFiles('input[type="file"]', fileURLToPath(new URL("../public/studio/amalfi-1.jpg", import.meta.url)));
    await page.locator(".chip").click();
    const slot = page.locator(".spread-wrap .slot").first();
    await slot.click();
    await slot.locator("canvas").click();
    await page.locator(".studio-inspector").getByRole("button", { name: "2", exact: true }).click();
    await click("Print sheets");
    assert.equal(await paper.inputValue(), "a4");

    for (const [id, label, width, height] of [
      ["6x4", "6 × 4 in", 152.4, 101.6],
      ["7x5", "7 × 5 in", 177.8, 127],
      ["a5", "A5", 148, 210],
    ]) {
      await paper.selectOption(id);
      const box = await sheet.boundingBox();
      assert.ok(Math.abs(box.width / box.height - width / height) < 0.001);
      const count = Number((await page.locator(".sheet-pager strong").innerText()).match(/of (\d+)/)[1]);
      assert.equal(count, id === "6x4" ? 2 : 1);
      if (id === "6x4") {
        await click("Next sheet");
        assert.equal(await page.locator(".sheet-pager strong").innerText(), "Sheet 2 of 2");
      }
      // A new paper size must invalidate the previous cut guide, even with the same sheet count.
      await click(id === "6x4" ? "Generate 6 × 4 in PDF" : "Cut guide");
      const report = await review.innerText();
      const summary = id === "a5" ? "1 A5 sheet" : `${count} sheet${count === 1 ? "" : "s"} (${label})`;
      assert.ok(report.includes(`2 prints · ${summary}`));
      assert.match(report, /100%/);
      const measured = review.getByRole("checkbox");
      assert.equal(await measured.isChecked(), false, "a printer check must not carry over to another paper size");
      await measured.check();
      if (id !== "6x4") assert.match(report, /changed/);
      const [download] = await Promise.all([page.waitForEvent("download"), click("Download PDF")]);
      assert.ok(download.suggestedFilename().endsWith(`-${id}.pdf`));
      await page.getByText(`Print all pages on ${label} paper at 100%.`).waitFor();
      const doc = await PDFDocument.load(await readFile(await download.path()));
      assert.equal(doc.getPageCount(), count, "photo paper must not include A4 plan pages");
      for (const p of doc.getPages()) {
        assert.ok(Math.abs(p.getWidth() * 25.4 / 72 - width) < 1e-6);
        assert.ok(Math.abs(p.getHeight() * 25.4 / 72 - height) < 1e-6);
      }
      assert.deepEqual(doc.getPages().flatMap((p) => photoSizes(doc, p)), [[61.5, 92.5], [61.5, 92.5]]);
      if (id === "6x4") {
        assert.equal(await page.locator(".sheet-pager strong").innerText(), "Sheet 1 of 2");
        // The download receipt starts at step one even after rechecking sheet two.
        await click("Next sheet");
      }
      await click("Show cut guide");
      assert.match(await page.locator(".print-position").innerText(), new RegExp(`Sheet 1 of ${count} · Step 1`));
      if (id === "6x4") {
        // This portrait photo can fit only when rotated. Check the visible cut guide on a phone.
        await page.setViewportSize({ width: 390, height: 844 });
        const guide = await sheet.boundingBox();
        const print = await sheet.locator(".sheet-photo").boundingBox();
        assert.ok(Math.abs(print.width / guide.width * width - 92.5) < 0.1);
        assert.ok(Math.abs(print.height / guide.height * height - 61.5) < 0.1);
        const cutWidth = await sheet.locator(".cut-highlight path").first().evaluate((path) => path.getBBox().width);
        assert.ok(Math.abs(cutWidth - width) < 0.001, "cut must span exactly the selected sheet");
        await page.setViewportSize(desktop);
      }
      await click("Print sheets");
    }
    console.log("ok    6×4, 7×5 and A5 PDFs retain physical sizes, copies and matching cut guides");

    await paper.selectOption("6x4");
    await click("Undo");
    assert.equal(await paper.inputValue(), "a5");
    await click("Redo");
    assert.equal(await paper.inputValue(), "6x4");
    await click("Arrange");
    await page.getByText("Saved in this browser", { exact: true }).waitFor();
    await page.reload();
    await click("Print sheets");
    assert.equal(await paper.inputValue(), "6x4");
    const rotate = page.getByLabel("Rotate to fit", { exact: true });
    await rotate.uncheck();
    assert.ok(await button("Print PDF").isDisabled());
    await click("Turn on Rotate to fit");
    assert.ok(await rotate.isChecked());
    assert.equal(await paper.inputValue(), "6x4");
    assert.ok(await button("Print PDF").isEnabled());
    await click("Arrange");
    await click("Full page · 80%");
    await click("Print sheets");
    for (const size of ["6x4", "7x5"]) {
      await paper.selectOption(size);
      assert.ok(await button("Print PDF").isDisabled());
      assert.ok(await button("Cut guide").isDisabled());
    }
    await click("Arrange");
    await click("Print sheets");
    await click("Use A5 paper");
    assert.equal(await paper.inputValue(), "a5");
    assert.ok(await button("Print PDF").isEnabled());
    assert.match(await sheet.locator(".sheet-photo").first().getAttribute("aria-label"), /118\.4 × 168 mm/);
    console.log("ok    paper survives undo and reload, oversized prints block export until they fit");

    // The new small photo fits, but the hero does not. Never offer an incomplete print job.
    await click("Arrange");
    await click("Hero plus three");
    await click("Photos");
    await page.locator(".chip").click();
    await page.locator(".spread-wrap .slot").nth(1).click();
    await click("Print sheets");
    await paper.selectOption("6x4");
    assert.equal(await sheet.count(), 0);
    const blocked = page.locator(".paper-fit-list button");
    assert.equal(await blocked.count(), 1);
    assert.match(await blocked.innerText(), /P1.*128 × 110 mm/s);
    assert.ok(await button("Print PDF").isDisabled());
    assert.ok(await button("Open cut guide").isDisabled());
    assert.ok(await button("Cut guide").isDisabled());
    await click("Use A5 paper");
    assert.match(await page.locator(".print-usage strong").innerText(), /3 prints/);
    console.log("ok    a partially fitting collection cannot produce a partial PDF or cut guide");
  } finally {
    await page.close();
  }
}
