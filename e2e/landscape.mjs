import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PDFDocument, degrees, rgb } from "pdf-lib";
import { dismissTour, openTools } from "./browser.mjs";

// The clip rectangle can be correct while the embedded PDF is still sideways.
// Render the downloaded file and look for the marks at both ends of the sheet.
export async function checkLandscape(browser, url) {
  const page = await browser.newPage();
  const renderer = await browser.newPage();
  const pdfjs = (name) => new URL("../node_modules/pdfjs-dist/build/" + name, import.meta.url);
  try {
    await renderer.addScriptTag({ path: pdfjs("pdf.min.mjs").pathname, type: "module" });
    await renderer.evaluate((worker) => {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        URL.createObjectURL(new Blob([worker], { type: "text/javascript" }));
    }, await readFile(pdfjs("pdf.worker.min.mjs"), "utf8"));
    await page.goto(url);
    await dismissTour(page);
    await page.reload({ waitUntil: "networkidle" });
    await openTools(page);
    await page.getByRole("button", { name: "Sheet sizer" }).click();
    const source = await PDFDocument.create();
    const mm = 72 / 25.4;
    const sheet = source.addPage([240 * mm, 140 * mm]);
    for (const x of [5, 225]) {
      sheet.drawRectangle({ x: x * mm, y: 65 * mm, width: 10 * mm, height: 10 * mm, color: rgb(1, 0, 0) });
    }
    for (const rotation of [0, 90, 180, 270]) {
      sheet.setRotation(degrees(rotation));
      const name = "landscape-" + rotation + ".pdf";
      await page.setInputFiles('input[type="file"]', {
        name, mimeType: "application/pdf", buffer: Buffer.from(await source.save()),
      });
      await page.getByText(name, { exact: true }).waitFor();
      const size = rotation % 180 ? "140 x 240" : "240 x 140";
      await page.getByText("Sheet prints at " + size + " mm").waitFor();
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button", { name: "Download PDF at true size" }).click(),
      ]);
      const bands = await renderer.evaluate(async (bytes) => {
        const pdf = await window.pdfjsLib.getDocument({ data: Uint8Array.from(bytes) }).promise;
        const first = await pdf.getPage(1);
        const viewport = first.getViewport({ scale: 25.4 * 2 / 72 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext("2d");
        await first.render({ canvasContext: ctx, viewport, canvas }).promise;
        const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const rows = [];
        for (let y = 0; y < canvas.height; y++) {
          let red = 0;
          for (let x = 0; x < canvas.width; x++) {
            const i = (y * canvas.width + x) * 4;
            if (data[i] > 220 && data[i + 1] < 30 && data[i + 2] < 30) red++;
          }
          if (red >= 18) rows.push(y);
        }
        await pdf.destroy();
        return rows;
      }, Array.from(await readFile(await download.path())));
      assert.ok(bands.length >= 36 && bands.length <= 42, "two full red squares at " + rotation);
      assert.ok(Math.abs(bands.at(-1) - bands[0] + 1 - 460) <= 2, "230 mm end to end at " + rotation);
    }
    console.log("ok    both 10 mm markers survive landscape PDF export at all four source rotations");
  } finally {
    await renderer.close();
    await page.close();
  }
}
