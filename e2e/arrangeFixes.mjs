import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PDFDocument, PDFName } from "pdf-lib";
import { dismissTour } from "./browser.mjs";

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
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), click("Add photos")]);
    await chooser.setFiles(photos(...ids));
    await page.getByRole("dialog", { name: "Arrange a trip" }).waitFor();
    assert.equal(await button(`Just added (${ids.length})`).getAttribute("aria-pressed"), "true");
  };
  const arrange = () => page.getByRole("button", { name: /^Arrange into / }).click();

  try {
    await page.goto(url);
    await dismissTour(page);
    await page.reload({ waitUntil: "networkidle" });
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
    await click("All photos");
    await page.getByLabel("Photo order").selectOption("keep");
    await arrange();
    assert.match(await page.locator("dialog .confirm").innerText(), /7 prints before · 7 after/);
    await click("Replace and arrange");
    await click("Print sheets");
    assert.equal(await usage(), before);
    console.log("ok    rearranging four photos retains all seven requested prints");

    await click("Arrange");
    await click("Project options");
    await click("New project");
    await page.getByRole("dialog", { name: "Your project" }).waitFor({ state: "hidden" });
    assert.equal(await page.locator(".chip:has(.placed-check)").count(), 0);
    await importPhotos(5, 6);
    assert.match(await page.locator("dialog .report").innerText(), /^2 photos/);
    await click("All unplaced (6)");
    assert.match(await page.locator("dialog .report").innerText(), /^6 photos/);
    await click("Just added (2)");
    await arrange();
    const placed = await page.locator(".chip:has(.placed-check) img").evaluateAll((imgs) =>
      imgs.map((img) => img.alt));
    assert.deepEqual(placed, ["amalfi-5.jpg", "amalfi-6.jpg"]);
    await click("Print sheets");
    assert.equal(await usage(), "2 prints · 1 A4 sheet");
    await click("Print PDF");
    const [download] = await Promise.all([page.waitForEvent("download"), click("Download PDF")]);
    const doc = await PDFDocument.load(await readFile(await download.path()));
    const sheet = doc.getPages().at(-1);
    const images = sheet.node.Resources().lookup(PDFName.of("XObject"));
    assert.equal(images.keys().length, 2);
    console.log("ok    the latest import exports only the two new photos from a shared tray of six");
  } finally {
    await page.close();
  }
}
