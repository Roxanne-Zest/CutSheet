import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { TOUR_SEEN_KEY } from "./browser.mjs";

const tools = {
  card: ["ReferenceCardPanel", ".card-preview"],
  sizer: ["SheetSizerPanel", ".sizer-stage"],
  cutpath: ["CutPathPanel", ".cutpath-stage"],
  journal: ["JournalApp", ".project-name"],
};

// Exercise the built app, including module preloads and worker requests.
// Match the source stem, never the hash or a vendor chunk's generated name.
async function visit(browser, url, mode) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const files = [];
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (req) => {
    const path = new URL(req.url()).pathname;
    if (/\.m?js$/.test(path)) files.push(path.split("/").pop());
  });
  if (mode) await page.addInitScript(({ mode, key }) => {
    if (location.protocol.startsWith("http")) {
      localStorage.setItem(key, "1");
      localStorage.setItem("cutsheet.mode", mode);
    }
  }, { mode, key: TOUR_SEEN_KEY });

  await page.goto(url, { waitUntil: "networkidle" });
  const [entry, selector] = tools[mode ?? "card"];
  await page.locator(selector).waitFor();
  const requested = (stem) => files.some((file) => file.startsWith(stem + "-"));
  const panels = Object.values(tools).map(([name]) => name).filter(requested);
  assert.deepEqual(panels, [entry], "only the chosen tool should load");
  for (const name of ["processing", "cutpath.worker", "photoImport", "TripArranger", "sampleJournal",
    "pdf", "pdfDraw", "pdf.worker.min", "sheetPdfSize", "refCardPdf", "sizerPdf", "pathPdf"]) {
    assert.equal(requested(name), false, name + " loaded before use");
  }
  // Include shared dependencies, even if a future build moves them out of the entry file.
  const bytes = await page.evaluate(() => performance.getEntriesByType("resource")
    .filter((r) => /\.m?js$/.test(r.name)).reduce((n, r) => n + r.decodedBodySize, 0));
  assert.ok(bytes > 0 && bytes < 500_000, "initial JavaScript bytes: " + bytes);
  console.log("ok   ", mode ?? "first tour", bytes, "bytes of JavaScript, only", entry);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const download = async (name) => {
    const [file] = await Promise.all([page.waitForEvent("download"), click(name)]);
    assert.equal(await file.failure(), null);
    return file;
  };
  const close = async () => {
    await page.close();
    assert.deepEqual(errors, []);
  };
  return { page, requested, click, download, close };
}

export async function checkLoading(browser, url) {
  {
    const { page, click, requested, close } = await visit(browser, url);
    await page.locator('[data-tour-step="promise"]').waitFor();
    assert.equal(requested("JournalApp"), false);
    const gate = Promise.withResolvers();
    await page.route("**/JournalApp-*.js", async (route) => {
      await gate.promise;
      await route.continue();
    });
    for (let i = 0; i < 7; i++) await click("Next");
    await page.locator('[data-tour-step="journal-trip"]').waitFor();
    await page.getByText("Opening Journal…").waitFor();
    // Force the preferred trip control to arrive after the tour's settling timers.
    await page.waitForTimeout(550);
    gate.resolve();
    await page.waitForFunction(() => {
      const target = document.querySelector('[data-tour="trip"]')?.getBoundingClientRect();
      const veil = document.querySelector(".tour-veil")?.getBoundingClientRect();
      return target && veil && Math.abs(target.left - veil.left - 6) < 1;
    });
    await click("Skip tour");
    await page.locator(".project-name").waitFor();
    assert.equal(requested("processing"), false);
    assert.equal(requested("cutpath.worker"), false);
    await close();
    console.log("ok    the tour follows late controls without starting a trace");
  }

  {
    const { page, click, download, requested, close } = await visit(browser, url, "card");
    const diameter = page.getByLabel("Custom circle diameter in millimetres");
    await diameter.fill("17.5");
    // Keep the original URL unavailable, as in browsers that cache a failed import.
    await page.route("**/SheetSizerPanel-*.js", (route) => route.abort());
    await click("Sheet sizer");
    await page.getByRole("alert").filter({ hasText: "Couldn’t open Sheet sizer" }).waitFor();
    await click("Reference card");
    assert.equal(await diameter.inputValue(), "17.5");
    await click("Sheet sizer");
    await click("Try again");
    await page.locator(".sizer-stage").waitFor();
    await click("Try sample sheet");
    await page.locator(".measure-canvas").waitFor();
    await download("Download PDF at true size");
    await click("Reference card");
    assert.equal(await diameter.inputValue(), "17.5");
    assert.equal(requested("refCardPdf"), false);
    const card = await download("Download reference card");
    assert.ok(requested("refCardPdf"));
    assert.equal(requested("pdf.worker.min"), false);
    await click("Sheet sizer");
    await page.setInputFiles('input[type="file"]', {
      name: "card.pdf", mimeType: "application/pdf", buffer: await readFile(await card.path()),
    });
    await page.getByText(/Trust the size this PDF declares/).waitFor();
    assert.ok(requested("pdf.worker.min"));
    await close();
    console.log("ok    a failed tool retries in place, card settings survive and only PDF input needs the reader");
  }

  {
    const { page, requested, click, download, close } = await visit(browser, url, "sizer");
    await click("Try sample sheet");
    await page.locator(".measure-canvas").waitFor();
    assert.equal(requested("pdfDraw") || requested("pdf") || requested("pdf.worker.min"), false);
    await download("Download PDF at true size");
    assert.ok(requested("sizerPdf"));
    assert.equal(requested("pdf.worker.min"), false);
    await close();
  }

  {
    const { page, requested, click, download, close } = await visit(browser, url, "cutpath");
    await click("Try sun");
    await page.getByText(/1 sticker found/).first().waitFor();
    assert.ok(requested("processing") && requested("cutpath.worker"));
    await download("SVG cut lines for Cricut");
    assert.equal(requested("pathPdf") || requested("pdfDraw"), false);
    await download("PDF trim guide");
    assert.ok(requested("pathPdf"));
    await close();
  }

  {
    const { page, requested, click, download, close } = await visit(browser, url, "journal");
    await click("Try the Amalfi Coast sample");
    await page.locator(".jb-leaf .slot canvas").first().waitFor();
    assert.ok(requested("photoImport"));
    await click("Print sheets");
    await click("Print PDF");
    assert.equal(requested("pdf") || requested("pdfDraw"), false);
    const gate = Promise.withResolvers();
    await page.route("**/pdf-*.js", async (route) => {
      await gate.promise;
      await route.continue();
    });
    const request = page.waitForRequest("**/pdf-*.js");
    const downloads = [];
    page.on("download", (d) => downloads.push(d));
    await click("Download PDF");
    await request;
    await click("Cancel export");
    gate.resolve();
    await click("Print PDF");
    await download("Download PDF");
    await page.getByText(/PDF ready/).waitFor();
    assert.equal(downloads.length, 1, "the cancelled import did not start an export");
    await close();
    console.log("ok    previews and SVG avoid PDF generation, cancellation works while the writer loads");
  }
}
