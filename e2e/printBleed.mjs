import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PDFDocument, PDFName } from "pdf-lib";
import { TOUR_SEEN_KEY } from "./browser.mjs";

// Read the actual photo JPEGs. A correct PDF rectangle alone does not prove
// that the bleed contains ink or that the final curved outline is intact.
export async function checkBleed(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  try {
    await page.addInitScript((key) => {
      localStorage.setItem(key, "1");
      localStorage.setItem("cutsheet.mode", "journal");
    }, TOUR_SEEN_KEY);
    await page.goto(url);
    await click("3 above hero");
    const red = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 1500;
      canvas.height = 650;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "red";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL().split(",")[1];
    });
    await page.setInputFiles('input[type="file"]', {
      name: "red.png", mimeType: "image/png", buffer: Buffer.from(red, "base64"),
    });
    const slots = page.locator(".spread-wrap .slot");
    for (let i = 0; i < 4; i++) {
      await page.locator(".chip").first().click();
      await slots.nth(i).click();
    }
    for (const [i, shape] of [[2, "Circle"], [3, "Arch"]]) {
      await slots.nth(i).click();
      await click(shape);
      await click("Done");
      await click("Photos");
    }
    await click("Print sheets");
    await page.getByLabel("Paper size", { exact: true }).selectOption("a5");
    await page.getByLabel("Rotate to fit", { exact: true }).check();
    await page.getByLabel("0.3 mm bleed", { exact: true }).check();
    await page.getByLabel("Round corners", { exact: true }).check();
    assert.match(await page.locator(".print-usage").innerText(), /4 prints · 1 A5 sheet/);
    await click("Print PDF");
    const [file] = await Promise.all([page.waitForEvent("download"), click("Download PDF")]);
    const doc = await PDFDocument.load(await readFile(await file.path()));
    assert.equal(doc.getPageCount(), 1);
    const images = doc.getPage(0).node.Resources().lookup(PDFName.of("XObject"));
    assert.equal(images.keys().length, 4);
    for (const key of images.keys()) {
      const photo = images.lookup(key);
      const colours = await page.evaluate(async (bytes) => {
        const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }));
        const { width: w, height: h } = bitmap;
        const ctx = new OffscreenCanvas(w, h).getContext("2d");
        ctx.drawImage(bitmap, 0, 0);
        bitmap.close();
        const rgb = (x, y) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3);
        return [rgb(1, 1), rgb(1, h / 2), rgb(w - 2, h / 2), rgb(w / 2, 1), rgb(w / 2, h - 2)];
      }, Array.from(photo.getContents()));
      // The source extends beyond the left and right but ends at the top
      // and bottom. Both kinds of edge still need ink beyond the cut.
      assert.ok(colours[0].every((c) => c > 235), "curved corner must stay masked");
      for (const [r, g, b] of colours.slice(1)) {
        assert.ok(r > 220 && g < 35 && b < 35, `missing photo bleed: ${[r, g, b]}`);
      }
    }
    console.log("ok    one A5 sheet retains ink beyond rounded, oval and arch cuts");
  } finally {
    await page.close();
  }
}
