import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PDFDocument, decodePDFRawStream } from "pdf-lib";
import { TOUR_SEEN_KEY } from "./browser.mjs";

// Read the physical image box from the PDF drawing operators on each page.
export function photoSizes(doc, page) {
  const contents = page.node.Contents();
  return (contents.asArray?.() ?? [contents]).flatMap((ref) => {
    const raw = decodePDFRawStream(doc.context.lookup(ref)).decode();
    return Buffer.from(raw).toString("latin1").split("q\n")
      .filter((block) => /\/Image[-\w]* Do/.test(block))
      .map((block) => {
        const scale = [...block.matchAll(/^(.+) cm$/gm)][2][1].split(" ").map(Number);
        return [scale[0], scale[3]].map((pt) => Number((pt * 25.4 / 72).toFixed(2)));
      });
  });
}

export async function checkFrames(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const slot = page.locator(".spread-wrap .slot");
  const size = async () => (await page.locator(".studio-size").innerText())
    .match(/([\d.]+) × ([\d.]+) mm/).slice(1).map(Number);

  try {
    await page.addInitScript((key) => {
      localStorage.setItem(key, "1");
      localStorage.setItem("cutsheet.mode", "journal");
    }, TOUR_SEEN_KEY);
    await page.goto(url);
    await click("Full page · 80%");
    const file = fileURLToPath(new URL("../public/studio/amalfi-1.jpg", import.meta.url));
    await page.setInputFiles('input[type="file"]', file);
    await page.locator(".chip").click();
    await slot.click();
    await slot.locator("canvas").click();
    assert.deepEqual(await size(), [118.4, 168]);
    await click("Resize frame");
    await button("Resize left edge").press("ArrowRight");
    assert.ok((await size())[0] < 118.4);
    await click("Undo");
    await slot.locator("canvas").click();
    assert.deepEqual(await size(), [118.4, 168]);

    await click("Resize frame");
    const right = button("Resize right edge");
    await right.hover();
    const box = await right.boundingBox();
    const pxPerMm = (await page.locator(".spread-wrap .spread").boundingBox()).width / 148;
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 3 * pxPerMm, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    const resized = await size();
    assert.ok(Math.abs(resized[0] - 121.4) < 0.5);
    assert.equal(resized[1], 168);
    await page.getByText("Saved in this browser", { exact: true }).waitFor();
    await page.reload();
    await slot.locator("canvas").click();
    assert.deepEqual(await size(), resized);

    await click("Done");
    await click("Layouts");
    await click("Delete page 1");
    await click("Delete page");
    await slot.waitFor({ state: "detached" });
    assert.ok(await button("Print sheets").isDisabled());
    await click("Photos");
    await page.locator('.chip img[alt="amalfi-1.jpg"]').waitFor();
    await click("Undo");
    await slot.locator("canvas").click();
    assert.deepEqual(await size(), resized);
    console.log("ok    frame resizing works by keyboard and drag, survives reload and undoing a last-page deletion");

    await click("Print sheets");
    await click("Print PDF");
    const [pdf] = await Promise.all([page.waitForEvent("download"), click("Download PDF")]);
    const doc = await PDFDocument.load(await readFile(await pdf.path()));
    assert.deepEqual(doc.getPages().map((p) => photoSizes(doc, p)), [[resized], [resized]]);
    console.log("ok    both the layout plan and packed print sheet use the resized photo dimensions");
  } finally {
    await page.close();
  }
  await checkTurnAndFill(browser, url);
}

// The coloured edges of this landscape picture are outside the original
// portrait crop. Both must reappear after rotating into the tall frame.
async function checkTurnAndFill(browser, url) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const button = (name) => page.getByRole("button", { name, exact: true });
  try {
    await page.addInitScript((key) => {
      localStorage.setItem(key, "1");
      localStorage.setItem("cutsheet.mode", "journal");
    }, TOUR_SEEN_KEY);
    await page.goto(url);
    await button("Pick a layout").tap();
    await button("Full page · 80%").tap();
    const image = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 840;
      canvas.height = 592;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#00ff00";
      ctx.fillRect(0, 0, 840, 592);
      ctx.fillStyle = "#ff0000";
      ctx.fillRect(0, 0, 90, 592);
      ctx.fillStyle = "#0000ff";
      ctx.fillRect(750, 0, 90, 592);
      return canvas.toDataURL().split(",")[1];
    });
    await button("Photos").tap();
    await page.setInputFiles('input[type="file"]', {
      name: "landscape.png", mimeType: "image/png", buffer: Buffer.from(image, "base64"),
    });
    await page.locator(".chip").waitFor({ state: "attached" });
    await button("Photos").last().tap();
    await page.locator(".chip").tap();
    const frame = page.locator(".spread-wrap .slot");
    await frame.tap();
    await frame.locator("canvas").tap();
    await button("Turn & fill").tap();
    const checkEdges = () => page.waitForFunction(() => {
      const canvas = document.querySelector(".spread-wrap .slot canvas");
      if (!canvas) return false;
      const pixel = (y) => canvas.getContext("2d").getImageData(canvas.width / 2, y, 1, 1).data;
      return pixel(3)[0] === 255 && pixel(canvas.height - 4)[2] === 255;
    });
    await checkEdges();
    await button("Resize frame").tap();
    await button("Resize right edge").waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await button("Done").tap();
    await page.reload();
    await checkEdges();
    console.log("ok    Turn & fill restores both ends of a landscape photo in a portrait frame on mobile");
  } finally {
    await page.close();
  }
}
