import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { TOUR_SEEN_KEY, openTools } from "./browser.mjs";

export async function checkWorkspace(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  context.setDefaultTimeout(15000);
  const errors = [];
  context.on("weberror", (event) => errors.push(event.error().message));
  await context.addInitScript(({ key, origin }) => {
    if (location.origin === origin) localStorage.setItem(key, "1");
  }, { key: TOUR_SEEN_KEY, origin: new URL(url).origin });
  const button = (page, name) => page.getByRole("button", { name, exact: true });
  const click = (page, name) => button(page, name).click();
  const saved = (page) => page.getByText("Saved in this browser", { exact: true }).waitFor();
  const open = async () => {
    const page = await context.newPage();
    await page.goto(url);
    await openTools(page);
    await click(page, "Journal");
    await saved(page);
    return page;
  };
  const upload = async (page, ids) => {
    await click(page, "Photos");
    const [picker] = await Promise.all([page.waitForEvent("filechooser"), click(page, "Add photos")]);
    await picker.setFiles(ids.map((id) =>
      fileURLToPath(new URL(`../public/studio/amalfi-${id}.jpg`, import.meta.url))));
  };
  const arrange = async (page) => {
    await page.getByLabel("Photo order").selectOption("name");
    await page.getByRole("button", { name: /^Arrange into / }).click();
    await page.locator(".jb-leaf .slot canvas").first().waitFor();
    await saved(page);
  };
  try {
    const a = await open();
    await a.evaluate(() => {
      const decode = window.createImageBitmap;
      window.createImageBitmap = function (...args) {
        window.createImageBitmap = decode;
        return new Promise((resolve) => { window.resumeImport = () => resolve(decode.apply(window, args)); });
      };
    });
    await upload(a, [5, 6]);
    await a.waitForFunction(() => !!window.resumeImport);
    await a.getByText(/Wait for this batch/).waitFor();
    assert.ok(await button(a, "Add photos").isDisabled());
    assert.ok(await a.locator('.studio-rail input[type="file"]').isDisabled());
    assert.ok(await button(a, "Project options").isDisabled());
    await a.evaluate(() => window.resumeImport());
    await arrange(a);
    await click(a, "Photos");
    assert.ok(await button(a, "Add photos").isEnabled());
    console.log("ok    importing locks the file picker and project switcher until the batch finishes");

    const b = await open();
    assert.equal(await b.locator(".chip").count(), 2);
    await click(a, "Project options");
    await click(a, "New project");
    await a.locator("dialog[open]").waitFor({ state: "hidden" });
    await click(a, "Project options");
    await a.getByLabel("Project name").fill("Birthday");
    await click(a, "Done");
    await upload(a, [1, 2, 3, 4]);
    await arrange(a);

    await click(b, "Project options");
    await b.locator(".saved-journal").filter({ hasText: "Birthday" }).click();
    await button(b, "Project options").filter({ hasText: "Birthday" }).waitFor();
    await b.locator(".jb-leaf .slot canvas").first().waitFor();
    assert.equal(await b.locator(".chip").count(), 6);
    assert.equal(await b.locator(".chip:has(.placed-check)").count(), 4);
    await click(b, "Print sheets");
    const review = b.getByRole("dialog", { name: "Before you print" });
    await click(b, "Print PDF");
    assert.match(await review.innerText(), /4 prints · 1 A4 sheet/);
    await Promise.all([b.waitForEvent("download"), click(b, "Download PDF")]);
    await click(b, "Show cut guide");
    assert.match(await b.locator(".print-position").innerText(), /Sheet 1 of 1/);
    console.log("ok    switching tabs refreshes the tray and exports the newly opened journal");

    await click(b, "Print sheets");
    assert.equal(await button(b, "Trimmer").getAttribute("aria-pressed"), "true");
    await click(b, "Trimmer");
    await click(b, "Cut guide");
    assert.equal(await review.count(), 0);
    await click(b, "Arrange");
    await b.locator(".jb-leaf .slot canvas").first().click();
    await b.locator(".studio-inspector").getByRole("button", { name: "4", exact: true }).click();
    await click(b, "Done");
    await saved(b);
    await b.reload();
    await openTools(b);
    await click(b, "Journal");
    await click(b, "Cut guide");
    assert.match(await review.innerText(), /changed/);
    assert.match(await review.innerText(), /7 prints · 2 A4 sheets/);
    await Promise.all([b.waitForEvent("download"), click(b, "Download PDF")]);
    await click(b, "Show cut guide");
    await b.locator(".print-position").filter({ hasText: "Sheet 1 of 2" }).waitFor();
    await click(b, "Arrange");
    await saved(b);
    await b.reload();
    await openTools(b);
    await click(b, "Journal");
    await click(b, "Cut guide");
    assert.match(await b.locator(".print-position").innerText(), /Sheet 1 of 2/);
    assert.equal(await review.count(), 0);
    assert.deepEqual(errors, []);
    console.log("ok    cut guide catches changes across reloads and accepts unchanged or reprinted sheets");
  } finally {
    await context.close();
  }
}
