import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PDFDocument, PDFName, decodePDFRawStream } from "pdf-lib";
import { dismissTour, openTools } from "./browser.mjs";

export async function checkArrangeFixes(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const usage = () => page.locator(".print-usage strong").innerText();
  const photos = (...ids) => ids.map((id) =>
    fileURLToPath(new URL(`../public/studio/amalfi-${id}.jpg`, import.meta.url)));
  const importPhotos = async (...ids) => {
    // Use the visible button. Setting files on a hidden input can bypass the
    // project dialog while the previous journal is still being saved.
    await click("Photos");
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), click("Add photos")]);
    await chooser.setFiles(photos(...ids));
    await page.getByRole("dialog", { name: "Arrange a trip" }).waitFor();
    assert.equal(await button(`Just added (${ids.length})`).getAttribute("aria-pressed"), "true");
  };
  const downloadPdf = async () => {
    await click("Print PDF");
    const [download] = await Promise.all([page.waitForEvent("download"), click("Download PDF")]);
    const doc = await PDFDocument.load(await readFile(await download.path()));
    await click("Dismiss");
    return doc;
  };
  const arrange = () => page.getByRole("button", { name: /^Arrange into / }).click();

  try {
    await page.goto(url);
    await dismissTour(page);
    await page.reload({ waitUntil: "networkidle" });
    await openTools(page);
    await click("Journal");

    await importPhotos(1, 2, 3, 4);
    await page.getByLabel("Photo order").selectOption("name");
    await arrange();
    await page.locator(".jb-leaf .slot canvas").first().click();
    await page.locator(".studio-inspector").getByRole("button", { name: "4", exact: true }).click();
    await click("Done");
    await click("Print sheets");
    const before = await usage();
    assert.match(before, /^7 prints/);
    await click("Arrange");
    await click("Arrange a trip");
    await click("Entire photo collection (4)");
    await page.getByLabel("Photo order").selectOption("keep");
    await arrange();
    assert.match(await page.locator("dialog .confirm").innerText(), /7 prints before · 7 after/);
    await click("Replace and arrange");
    await click("Print sheets");
    assert.equal(await usage(), before);
    console.log("ok    rearranging four photos retains all seven requested prints");

    await click("Arrange");
    await page.locator(".jb-leaf .slot canvas").first().click();
    await page.locator('.studio-inspector [title="Rotate right"]').click();
    await page.getByLabel("Straighten", { exact: true }).fill("6.5");
    await click("Arch");
    await click("Done");
    await click("Arrange a trip");
    assert.equal(await button("This journal only (4)").getAttribute("aria-pressed"), "true");
    await page.getByLabel("Photo order").selectOption("keep");
    await arrange();
    await click("Replace and arrange");
    await page.locator(".jb-leaf .slot canvas").first().click();
    assert.equal(await page.getByLabel("Straighten", { exact: true }).inputValue(), "6.5");
    assert.match(await button("Arch").getAttribute("class"), /active/);
    await click("Done");
    await click("Print sheets");
    const sheetCount = Number((await usage()).match(/(\d+) A4/)[1]);
    const shaped = await downloadPdf();
    // Each arch has two cubic curves. Look only at the dashed cut paths on
    // the print sheets, independent of labels and assembly illustrations.
    let arches = 0;
    for (const sheet of shaped.getPages().slice(-sheetCount)) {
      const contents = sheet.node.Contents();
      for (const ref of contents.asArray?.() ?? [contents]) {
        const bytes = decodePDFRawStream(shaped.context.lookup(ref)).decode();
        const paths = Buffer.from(bytes).toString("latin1").split("q\n");
        arches += paths.filter((path) => path.includes("[1.6 1.6] 0 d") &&
          path.match(/ c\n/g)?.length === 2).length;
      }
    }
    assert.equal(arches, 4);
    console.log("ok    edited photos keep their angle and all four arch guides on the exported sheets");

    await click("Arrange");
    await click("Project options");
    await click("New project");
    await page.getByRole("dialog", { name: "Your project" }).waitFor({ state: "hidden" });
    assert.equal(await page.locator(".chip:has(.placed-check)").count(), 0);
    await click("Arrange a trip");
    assert.equal(await button("Entire photo collection (4)").getAttribute("aria-pressed"), "false");
    assert.ok(await button("Choose photos to arrange").isDisabled());
    await page.keyboard.press("Escape");
    await importPhotos(5, 6);
    assert.match(await page.locator("dialog .report").innerText(), /^2 photos/);
    await click("Entire photo collection (6)");
    assert.match(await page.locator("dialog .report").innerText(), /^6 photos/);
    await click("Just added (2)");
    await arrange();
    const placed = await page.locator(".chip:has(.placed-check) img").evaluateAll((imgs) =>
      imgs.map((img) => img.alt));
    assert.deepEqual(placed, ["amalfi-5.jpg", "amalfi-6.jpg"]);
    await click("Print sheets");
    assert.equal(await usage(), "2 prints · 1 A4 sheet");
    const doc = await downloadPdf();
    const sheet = doc.getPages().at(-1);
    const images = sheet.node.Resources().lookup(PDFName.of("XObject"));
    assert.equal(images.keys().length, 2);
    console.log("ok    the latest import exports only the two new photos from a shared tray of six");

    await click("Arrange");
    await click("Undo");
    await click("Arrange a trip");
    assert.equal(await button("Just added (2)").getAttribute("aria-pressed"), "true");
    await page.keyboard.press("Escape");
    await page.getByText("Saved in this browser", { exact: true }).waitFor();
    await page.reload({ waitUntil: "networkidle" });
    await click("Arrange a trip");
    assert.equal(await button("Just added (2)").getAttribute("aria-pressed"), "true");
    await page.getByLabel("Photo order").selectOption("name");
    await arrange();
    await click("Arrange a trip");
    assert.equal(await button("This journal only (2)").getAttribute("aria-pressed"), "true");
    assert.ok(await button("Just added (0)").isDisabled());
    await click("Entire photo collection (6)");
    assert.match(await page.locator("dialog .report").innerText(), /^6 photos/);
    await click("This journal only (2)");
    await page.getByLabel("Photo order").selectOption("reverse");
    assert.match(await page.locator("dialog .report").innerText(), /^2 photos/);
    assert.match(await page.locator("dialog").innerText(), /Starts with amalfi-6.jpg/);
    await arrange();
    await click("Replace and arrange");
    assert.deepEqual(await page.locator(".chip:has(.placed-check) img").evaluateAll((imgs) =>
      imgs.map((img) => img.alt)), placed);
    await click("Print sheets");
    assert.equal(await usage(), "2 prints · 1 A4 sheet");
    console.log("ok    undo and reload keep the latest import, journal-only reverse leaves the tray alone");
  } finally {
    await page.close();
  }
}
