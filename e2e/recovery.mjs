import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PDFDocument } from "pdf-lib";
import { TOUR_SEEN_KEY } from "./browser.mjs";

async function workspace(browser, url, mode, test) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  // Respond once with a damaged module. Even after reconnecting, browsers
  // can remember a syntax error for a particular module URL.
  const pending = new Set();
  const damage = (stem, body) => {
    pending.add(stem);
    return page.route((url) => url.pathname.includes(`/${stem}-`) && url.pathname.endsWith(".js"), (route) => {
      pending.delete(stem);
      return route.fulfill({ status: 200, contentType: "application/javascript", body });
    }, { times: 1 });
  };
  const errors = [];
  const files = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("download", (file) => files.push(file));
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  const download = async (name) => {
    const [file] = await Promise.all([page.waitForEvent("download"), click(name)]);
    assert.equal(await file.failure(), null);
    assert.equal(files.length, 1, "only the successful retry should download a file");
    return PDFDocument.load(await readFile(await file.path()));
  };
  try {
    await page.addInitScript(({ key, mode }) => {
      if (location.protocol.startsWith("http")) {
        localStorage.setItem(key, "1");
        localStorage.setItem("cutsheet.mode", mode);
      }
    }, { key: TOUR_SEEN_KEY, mode });
    await page.goto(url);
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) errors.push("The app reloaded during recovery");
    });
    await test({ page, click, download, damage });
    assert.deepEqual([...pending], [], "all damaged responses should be exercised");
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

export async function checkRecovery(browser, url) {
  await workspace(browser, url, "card", async ({ page, click }) => {
    await page.locator(".card-preview").waitFor();
    // Both responses are valid CSS. Neither contains the Journal layout.
    const broken = ["", ".studio-stage { display: flex }"];
    await page.route("**/JournalApp-*.css*", (route) =>
      route.fulfill({ status: 200, contentType: "text/css", body: broken.shift() }), { times: 2 });
    for (const action of ["Journal", "Try again"]) {
      await Promise.all([page.waitForResponse("**/JournalApp-*.css*"), click(action)]);
      await page.getByRole("alert").filter({ hasText: "Couldn’t open Journal" }).waitFor();
      assert.equal(await page.locator(".studio-rail").count(), 0, "never mount an unstyled Journal");
    }
    await click("Try again");
    await click("Try the Amalfi Coast sample");
    await page.locator(".jb-leaf .slot canvas").first().waitFor();
    await click("Print sheets");
    await click("Cut guide");
    await click("Next");
    await page.locator(".print-position").filter({ hasText: "Step 2 of" }).waitFor();
    console.log("ok    empty and incomplete stylesheets offer retries before opening Journal");
  });

  await workspace(browser, url, "card", async ({ page, click, damage, download }) => {
    await page.locator(".card-preview").waitFor();
    const library = [];
    page.on("request", (r) => {
      if (/\/es-[\w-]+\.js$/.test(new URL(r.url()).pathname)) library.push(r.url());
    });
    await damage("es", "export {");
    await click("Download reference card");
    await page.getByRole("alert").filter({ hasText: /PDF/i }).waitFor();
    const card = await download("Download reference card");
    assert.equal(card.getPageCount(), 1);
    assert.equal(library.length, 2, "one damaged library and one working retry");
    await click("Sheet sizer");
    await click("Try sample sheet");
    await page.locator(".measure-canvas").waitFor();
    const [sheet] = await Promise.all([page.waitForEvent("download"), click("Download PDF at true size")]);
    const pdf = await PDFDocument.load(await readFile(await sheet.path()));
    assert.equal(pdf.getPageCount(), 1);
    assert.equal(library.length, 2, "the second tool should reuse the repaired library");
    assert.equal(await page.getByRole("alert").count(), 0);
    console.log("ok    Sheet sizer exports on the first click after Reference card repairs PDF loading");
  });

  await workspace(browser, url, "card", async ({ page, click, download, damage }) => {
    await page.locator(".card-preview").waitFor();
    await page.route("**/JournalApp-*.css", (route) => route.abort(), { times: 1 });
    await click("Journal");
    await click("Try again");
    await click("Try the Amalfi Coast sample");
    await page.locator(".jb-leaf .slot canvas").first().waitFor();
    const rail = await page.locator(".studio-rail").boundingBox();
    assert.ok(rail.height > page.viewportSize().height / 2, "restored Journal needs its stylesheet");

    await damage("TripArranger", "");
    await click("Arrange a trip");
    await click("Try again");
    await page.getByRole("group", { name: "Photos to arrange" }).waitFor();
    await click("Close");

    await click("Print sheets");
    await damage("pdf", "export {");
    await click("Print PDF");
    await click("Download PDF");
    await page.locator(".studio-status").filter({ hasText: /PDF/i }).waitFor();
    await click("Print PDF");
    const pdf = await download("Download PDF");
    assert.ok(pdf.getPageCount() > 1, "journal includes plan and print pages");
    await page.getByText(/PDF ready/).waitFor();
    // On a failed CSS retry the preview used to cover the navigation buttons.
    await click("Cut guide");
    await click("Next");
    await page.locator(".print-position").filter({ hasText: "Step 2 of" }).waitFor();
    console.log("ok    Journal recovers its layout, arranger, PDF and cut controls without a reload");
  });

  await workspace(browser, url, "cutpath", async ({ page, click, download, damage }) => {
    await page.locator(".cutpath-stage").waitFor();
    await damage("sheetLayout", "export {");
    await click("Sheet sizer");
    await click("Try again");
    const image = fileURLToPath(new URL("../public/studio/amalfi-1.jpg", import.meta.url));
    await page.setInputFiles('input[type="file"]', image);
    const distance = page.getByLabel("Distance in pixels", { exact: true });
    await distance.fill("100");
    await click("19 mm");

    await damage("ReferenceCardPanel", "");
    await click("Reference card");
    await click("Try again");
    await page.locator(".card-preview").waitFor();
    await click("Sheet sizer");
    assert.equal(await distance.inputValue(), "100");
    assert.equal(await page.getByLabel("Real size of the measured feature, in millimetres").inputValue(), "19");

    // Fail the shared pdf-lib dependency, not the Sheet sizer entry itself.
    await damage("es", "export {");
    await click("Download PDF at true size");
    await page.getByRole("alert").filter({ hasText: /PDF/i }).waitFor();
    const pdf = await download("Download PDF at true size");
    assert.equal(pdf.getPageCount(), 1);
    assert.equal(await page.getByRole("alert").count(), 0);
    console.log("ok    retries restore shared dependencies and preserve a measured sheet across a broken tool");
  });
}
