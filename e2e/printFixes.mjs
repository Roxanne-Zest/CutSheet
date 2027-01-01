import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PDFDocument, PDFName, decodePDFRawStream } from "pdf-lib";
import { dismissTour, openTools } from "./browser.mjs";

// Read the translation, rotation and size of every painted image in the PDF.
// Compare the actual image centres and dimensions with the matching A4 preview.
async function checkPositions(page, pdfPage) {
  const streams = pdfPage.node.Contents();
  const content = (streams.asArray?.() ?? [streams]).map((ref) =>
    Buffer.from(decodePDFRawStream(pdfPage.doc.context.lookup(ref)).decode()).toString("latin1")).join("\n");
  const mm = 25.4 / 72;
  const boxes = content.split("q\n").filter((block) => /\/Image[-\w]* Do/.test(block)).map((block) => {
    const [translate, rotate, scale] = block.split("\n").filter((s) => s.endsWith(" cm"))
      .map((s) => s.split(" ").map(Number));
    const w = scale[0], h = scale[3];
    return [
      (translate[4] + (rotate[0] * w + rotate[2] * h) / 2) * mm,
      297 - (translate[5] + (rotate[1] * w + rotate[3] * h) / 2) * mm,
      w * mm, h * mm, Math.round(-rotate[1]) * 90,
    ];
  });
  const preview = await page.locator(".print-desk .sheet-photo").evaluateAll((photos) =>
    photos.map(({ style: s }) => [
      parseFloat(s.left) * 2.1, parseFloat(s.top) * 2.97,
      parseFloat(s.width) * 2.1, parseFloat(s.height) * 2.97,
      Number(s.transform.match(/rotate\((\d+)deg\)/)[1]),
    ]));
  assert.ok(boxes.length);
  assert.equal(boxes.length, preview.length);
  for (const box of preview) {
    const index = boxes.findIndex((b) => b.every((n, i) => Math.abs(n - box[i]) < 0.01));
    assert.notEqual(index, -1, `PDF did not match sheet at ${box.join(", ")}`);
    boxes.splice(index, 1);
  }
}

export async function checkPrintFixes(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const dialog = (name) => page.getByRole("dialog", { name, exact: true });
  const position = () => page.locator(".print-position").innerText();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(url);
    await dismissTour(page);
    await page.reload({ waitUntil: "networkidle" });
    await openTools(page);
    await click("Journal");
    await click("Project options");
    await page.getByLabel("Project name").fill("Original project");
    await click("Done");
    await click("Try the Amalfi Coast sample");
    await page.waitForSelector(".journal-book[data-sample] .jb-leaf .slot canvas");
    for (const width of [761, 820, 1090, 1024]) {
      await page.setViewportSize({ width, height: 768 });
      await page.locator(".jb-leaf .slot").first().click();
      await page.waitForSelector(".studio-inspector");
      await click("Choose a layout");
      await page.waitForSelector(".rail-tabs button.active:focus");
      assert.ok(await page.locator(".studio-layouts").isVisible());
      assert.equal(await page.locator(".studio-inspector").count(), 0);
    }
    console.log("ok    the tablet layout picker replaces the active photo inspector");

    await click("Print sheets");
    await click("Print PDF");
    const review = dialog("Before you print");
    assert.match(await review.innerText(), /12 prints · 1 A4 sheet/);
    await click("Check your printer");
    await page.waitForSelector(".card-preview");
    await click("Journal");
    await review.waitFor();
    await review.getByRole("checkbox").check();

    // Hold only the first real canvas encoding so the race is deterministic.
    await page.evaluate(() => {
      const original = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (...args) {
        HTMLCanvasElement.prototype.toBlob = original;
        window.resumeEncode = () => original.apply(this, args);
      };
    });
    await click("Download PDF");
    await page.waitForFunction(() => !!window.resumeEncode);
    assert.ok(await dialog("Preparing your PDF").evaluate((el) => el.matches(":modal")));
    const scissors = page.locator(".print-pair button").filter({ hasText: "Scissors" });
    const box = await scissors.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.press("Control+z");
    assert.equal(await scissors.getAttribute("aria-pressed"), "false");
    const [download] = await Promise.all([
      page.waitForEvent("download"), page.evaluate(() => window.resumeEncode()),
    ]);
    const doc = await PDFDocument.load(await readFile(await download.path()));
    assert.equal(doc.getPageCount(), 5);
    assert.equal(doc.getPages().at(-1).node.Resources().lookup(PDFName.of("XObject")).keys().length, 12);
    await page.getByText(/Print page 5 on photo paper/).waitFor();
    await click("Dismiss");
    await click("Cut guide");
    assert.match(await position(), /Sheet 1 of 1/);
    await checkPositions(page, doc.getPage(4));
    console.log("ok    settings stay locked until the matching one-sheet PDF has downloaded");

    await click("Print sheets");
    await click("Scissors");
    await click("Cut guide");
    assert.match(await review.innerText(), /changed/);
    assert.ok(await review.getByRole("checkbox").isChecked());
    const [updated] = await Promise.all([page.waitForEvent("download"), click("Download PDF")]);
    const second = await PDFDocument.load(await readFile(await updated.path()));
    assert.equal(second.getPageCount(), 6);
    await page.getByText(/Print pages 5–6 on photo paper/).waitFor();
    await click("Dismiss");
    await checkPositions(page, second.getPage(4));
    await click("Next sheet");
    await click("Cut guide");
    await click("Next");
    const last = await position();
    assert.match(last, /Sheet 2 of 2 · Step 7 of 7/);
    await checkPositions(page, second.getPage(5));
    await page.locator(".sheet-photo").first().click();
    assert.match(await dialog("Where it goes").innerText(), /Page \d/);
    await click("Back to sheet");
    assert.equal(await position(), last);
    await page.locator(".sheet-photo").first().click();
    await click("Edit in journal");
    await click("Cut guide");
    assert.equal(await position(), last);
    console.log("ok    changed layout requires new PDF, position survives print lookup and return");

    await click("Arrange");
    await click("Photos");
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), click("Start with my photos")]);
    await chooser.setFiles([1, 2].map((i) =>
      fileURLToPath(new URL(`../public/studio/amalfi-${i}.jpg`, import.meta.url))));
    await dialog("Arrange a trip").waitFor();
    await page.getByRole("button", { name: /^Arrange into / }).click();
    await page.waitForSelector(".journal-book:not([data-sample]) .slot canvas");
    assert.equal(await page.locator(".chip").count(), 2);
    await click("Project options");
    await button("Original project · 0 pages").waitFor();
    await page.getByLabel("Project name").fill("Amalfi 🍋");
    await click("Done");
    await click("Print sheets");
    await page.getByLabel("Crop marks", { exact: true }).uncheck();
    await page.getByLabel("P-ID labels", { exact: true }).check();
    await click("Generate A4 PDF");
    const warnings = await review.innerText();
    assert.match(warnings, /below 200 dpi/);
    assert.match(warnings, /Photo numbers will print on the images/);
    assert.match(warnings, /Cut marks are off/);
    const [own] = await Promise.all([page.waitForEvent("download"), click("Download PDF")]);
    const ownPdf = await PDFDocument.load(await readFile(await own.path()));
    assert.match(ownPdf.getTitle(), /Amalfi 🍋/);
    await click("Arrange");
    await page.getByText("Saved in this browser").waitFor();
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForSelector(".journal-book:not([data-sample]) .slot canvas");
    assert.equal(await page.locator(".chip").count(), 2);
    assert.match(await button("Project options").innerText(), /Amalfi 🍋/);
    assert.deepEqual(errors, []);
    console.log("ok    both PDF routes show preflight and starting from the sample saves a separate journal");
  } finally {
    await page.close();
  }
}
