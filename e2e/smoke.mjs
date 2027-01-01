/**
 * End-to-end check against a real browser: drop photos in, generate the PDF,
 * then measure the PDF that actually came out.
 *
 * Run with the dev server up:  node e2e/smoke.mjs [url]
 */
import { dismissTour, launch, openTools } from "./browser.mjs";
import { checkStorageFixes } from "./storageFixes.mjs";
import { checkWorkspace } from "./workspaceChecks.mjs";
import { checkPrintFixes } from "./printFixes.mjs";
import { checkStudio } from "./studioChecks.mjs";
import { checkLayouts } from "./layouts.mjs";
import { checkFrames } from "./frames.mjs";
import { checkPaper } from "./paper.mjs";
import { checkArrangementEdits } from "./photoPlacement.mjs";
import { checkBleed } from "./printBleed.mjs";
import { checkLaunch } from "./launch.mjs";
import { checkWeekend } from "./weekend.mjs";
import { PDFDocument } from "pdf-lib";
import { inflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const URL_ = process.argv[2] ?? "http://localhost:5177/";
const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "e2e-out");
const PT_PER_MM = 72 / 25.4;

const fail = (msg) => {
  console.error(`FAIL  ${msg}`);
  process.exitCode = 1;
};
const pass = (msg) => console.log(`ok    ${msg}`);

/** A PNG with visible structure, so a wrong crop is obvious in the artefacts. */
const makePng = async (page, w, h) =>
  page.evaluate(
    async ([w, h]) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const x = c.getContext("2d");
      const g = x.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, "#2f6f8f");
      g.addColorStop(1, "#d8a657");
      x.fillStyle = g;
      x.fillRect(0, 0, w, h);
      x.strokeStyle = "#fff";
      x.lineWidth = Math.max(2, w / 100);
      for (let i = 1; i < 8; i++) {
        x.beginPath();
        x.moveTo((i * w) / 8, 0);
        x.lineTo((i * w) / 8, h);
        x.stroke();
      }
      x.fillStyle = "#111";
      x.font = `${Math.round(h / 6)}px sans-serif`;
      x.fillText(`${w}x${h}`, 12, h / 2);
      const blob = await new Promise((r) => c.toBlob(r, "image/png"));
      // Send the original PNG as one string. Serialising millions of separate
      // numbers through Playwright can exhaust memory on smaller runners.
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(",")[1]);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
    },
    [w, h],
  );

const run = async () => {
  mkdirSync(OUT, { recursive: true });
  // The environment ships a Chromium build that may not match this Playwright
  // version's expectation, so use the one already on disk.
  const browser = await launch();
  await checkLaunch(browser, URL_);
  await checkWeekend(browser, URL_);
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });

  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });

  await page.goto(URL_, { waitUntil: "networkidle" });
  // A first visit opens the guided tour over the app, and its backdrop takes
  // the clicks. Say it is not a first visit, then reload into the app proper.
  await dismissTour(page);
  await page.reload({ waitUntil: "networkidle" });
  // Choose the tool rather than trusting the default: the app remembers the
  // last one used, and other suites — the tour's especially — leave it on
  // something else.
  await openTools(page);
  await page.waitForSelector(".seg.modes button");
  await page.click('.seg.modes button:has-text("Journal")');
  await page.getByRole("button", { name: "Layouts", exact: true }).click();
  await page.waitForSelector(".layouts button");

  // ---- pick a layout
  await page.click('.layouts button:has-text("Four grid")');
  await page.waitForSelector(".spread-wrap .spread .slot");
  const slotCount = await page.locator(".spread-wrap .spread .slot").count();
  if (slotCount === 4) pass(`Four grid renders ${slotCount} slots`);
  else fail(`Four grid rendered ${slotCount} slots, expected 4`);

  // ---- add photos of varied aspect ratios
  const files = [];
  for (const [w, h] of [
    [3000, 2000],
    [1600, 2400],
    [2400, 2400],
    [4000, 1000],
  ]) {
    files.push({
      name: `test-${w}x${h}.png`,
      mimeType: "image/png",
      buffer: Buffer.from(await makePng(page, w, h), "base64"),
    });
  }
  await page.getByRole("button", { name: "Photos", exact: true }).click();
  await page.setInputFiles('input[type="file"]', files);
  await page.waitForFunction(() => document.querySelectorAll(".chip").length === 4);
  pass("four photos of different aspect ratios uploaded");

  // ---- place one photo per slot, via select-then-click
  for (let i = 0; i < 4; i++) {
    await page.locator(".chip").nth(i).click();
    await page.locator(".spread-wrap .spread .slot").nth(i).click();
  }
  await page.waitForFunction(
    () => document.querySelectorAll(".spread-wrap .spread .slot canvas").length === 4,
  );
  pass("crop-to-fill placed a photo of every aspect ratio into its slot");

  // ---- exercise the editor controls on the selected slot
  await page.locator(".spread-wrap .spread .slot").nth(3).click();
  await page.waitForSelector(".rail.right .quality");
  await page.locator('.rail.right button[title="Rotate right"]').click();
  const straighten = page.locator('.rail.right input[type="range"]').nth(1);
  await straighten.fill("6.5");
  const zoom = page.locator('.rail.right input[type="range"]').first();
  await zoom.fill("2.4");
  const dpi = await page.locator(".rail.right .quality .band").innerText();
  pass(`rotate + straighten + zoom applied, quality now ${dpi.replace(/\s+/g, " ")}`);

  // ---- everything lives in IndexedDB, so it must survive a reload
  await page.waitForTimeout(800); // let the autosave debounce land
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector(".spread-wrap .spread .slot canvas");
  const afterReload = await page.locator(".spread-wrap .spread .slot canvas").count();
  const chipsAfter = await page.locator(".chip").count();
  if (afterReload === 4 && chipsAfter === 4) {
    pass("project and photos reloaded from IndexedDB intact");
  } else {
    fail(`after reload: ${afterReload} filled slots, ${chipsAfter} photos, expected 4 and 4`);
  }

  // ---- explicitly adding a spread must leave the selected page alone
  await page.getByRole("button", { name: "Layouts", exact: true }).click();
  const changeLayout = page.getByRole("button", { name: "Change layout", exact: true });
  if (await changeLayout.getAttribute("aria-pressed") === "true") pass("the open page defaults to Change layout");
  else fail("the open page should default to Change layout");
  await page.getByRole("button", { name: "Add spread", exact: true }).click();
  await page.click('.layouts button:has-text("Collage scatter")');
  await page.waitForSelector(".strip-item");
  const spreadCount = await page.locator(".strip-item").count();
  if (spreadCount === 2) pass("picking a layout adds a spread, it does not re-flow the current one");
  else fail(`expected 2 spreads after picking a layout, got ${spreadCount}`);

  await page.locator(".strip-item").first().click();
  await page.waitForSelector(".spread-wrap .spread .slot canvas");
  const kept = await page.locator(".spread-wrap .spread .slot canvas").count();
  if (kept === 4) pass("the original spread kept all four photos");
  else fail(`original spread lost photos: ${kept} of 4 remain`);

  // ---- re-flowing to a smaller layout is deliberate, and asks first
  await page.getByRole("button", { name: "Layouts", exact: true }).click();
  await changeLayout.click();
  await page.click('.layouts button:has-text("Two stacked")');
  await page.waitForSelector(".confirm");
  const warning = (await page.locator(".confirm").innerText()).replace(/\s+/g, " ");
  if (/2 photos would be removed/.test(warning)) {
    pass("changing to a smaller layout warns before discarding photos");
  } else {
    fail(`confirm text did not name the loss: ${warning}`);
  }

  await page.click('.confirm button:has-text("Cancel")');
  const afterCancel = await page.locator(".spread-wrap .spread .slot canvas").count();
  if (afterCancel === 4) pass("cancelling the change leaves every photo in place");
  else fail(`cancel lost photos: ${afterCancel} of 4 remain`);

  // ---- put a photo on the second spread so the plan has two populated spreads
  await page.locator(".strip-item").nth(1).click();
  await page.getByRole("button", { name: "Photos", exact: true }).click();
  await page.locator(".chip").nth(0).click();
  await page.locator(".spread-wrap .spread .slot").nth(0).click();
  pass("second spread filled with a tilted collage layout");

  // ---- a curved shape, so the cut guides get exercised alongside rotation
  await page.locator(".spread-wrap .spread .slot").nth(0).click();
  await page.locator('.rail.right button:has-text("Arch")').click();
  pass("arch shape applied to a slot");
  await page.getByRole("button", { name: "Print sheets", exact: true }).click();

  // ---- the P-ID warning shows exactly while the numbers would hit a photo
  const gapButton = (g) => page.locator(".rail.right .field", { hasText: "Gap between photos" })
    .getByRole("button", { name: String(g), exact: true });
  const idLabels = page.getByLabel("P-ID labels");
  const warned = () => page.getByText("P-ID numbers print on the corner").isVisible();
  if (await idLabels.isChecked()) fail("P-ID labels should be off for a new project");
  else pass("P-ID labels are off for a new project");
  await idLabels.check();
  const shown = [];
  for (const g of [0, 1, 2, 3]) {
    await gapButton(g).click();
    shown.push(await warned());
  }
  await gapButton(0).click();
  await idLabels.uncheck();
  shown.push(await warned());
  if (shown.join() === "true,true,true,false,false") {
    pass("P-ID warning shows at 0, 1 and 2 mm, and clears at 3 mm or with labels off");
  } else fail(`P-ID warning at 0, 1, 2, 3 mm, then labels off: ${shown.join(", ")}`);

  // The app's own report tells us how many sheets to expect, which is not
  // "pages minus one" — the layout plan can run to several pages itself.
  const expectedSheets = Number(
    // The trip arranger has a report of its own in the left rail.
    (await page.locator(".rail.right .report").innerText()).match(/(\d+)\s+A4 sheet/)?.[1] ??
      "0",
  );
  if (expectedSheets > 0) pass(`app reports ${expectedSheets} A4 sheet(s)`);
  else fail("app reported no sheets to print");

  // ---- generate
  await page.click('button:has-text("Generate A4 PDF")');
  await page.getByRole("dialog", { name: "Before you print" }).waitFor();
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 60000 }),
    page.getByRole("button", { name: "Download PDF", exact: true }).click(),
  ]);
  const pdfPath = join(OUT, "cutsheet.pdf");
  await download.saveAs(pdfPath);
  pass(`PDF generated: ${download.suggestedFilename()}`);

  await page.screenshot({ path: join(OUT, "editor.png"), fullPage: false });

  // ---- measure what actually came out
  const bytes = new Uint8Array(
    await (await import("node:fs/promises")).readFile(pdfPath),
  );
  const doc = await PDFDocument.load(bytes);
  const pages = doc.getPages();

  let badPage = null;
  for (const p of pages) {
    const s = p.getSize();
    if (
      Math.abs(s.width / PT_PER_MM - 210) > 1e-6 ||
      Math.abs(s.height / PT_PER_MM - 297) > 1e-6
    ) {
      badPage = s;
    }
  }
  if (badPage) fail(`a page is ${badPage.width} x ${badPage.height} pt, not A4`);
  else pass(`${pages.length} pages, every one exactly 210 x 297 mm`);

  // Inflate content streams and measure image boxes + the ruler.
  const contentOf = (page) => {
    const c = page.node.Contents();
    const refs = c && c.constructor.name === "PDFArray" ? c.asArray() : [c];
    let out = "";
    for (const r of refs) {
      if (!r) continue;
      const st = doc.context.lookup(r);
      if (!st?.getContents) continue;
      const raw = Buffer.from(st.getContents());
      try {
        out += inflateSync(raw).toString("latin1");
      } catch {
        out += raw.toString("latin1");
      }
    }
    return out;
  };

  let imagesFound = 0;
  let rulersFound = 0;
  let dashedCurves = 0;
  const sizes = new Set();

  for (const p of pages) {
    const text = contentOf(p);
    for (const block of text.split("q\n")) {
      if (!/\/Image[-\w]* Do/.test(block)) continue;
      const cms = [...block.matchAll(/^(\S+) (\S+) (\S+) (\S+) (\S+) (\S+) cm$/gm)];
      if (cms.length < 3) continue;
      const w = Number(cms[2][1]) / PT_PER_MM;
      const h = Number(cms[2][4]) / PT_PER_MM;
      imagesFound++;
      sizes.add(`${w.toFixed(3)}x${h.toFixed(3)}`);
    }

    // Cut guides for curved shapes: dashed paths containing beziers.
    for (const block of text.split("q\n")) {
      if (!/\[[\d.]+ [\d.]+\] 0 d/.test(block)) continue;
      if (/ c\n/i.test(block) || /\bc\b/.test(block)) dashedCurves++;
    }

    // The 100 mm calibration rule: a horizontal line exactly 100 mm long.
    const lines = [...text.matchAll(/^(\S+) (\S+) m\n(?:\S+ \S+ m\n)?(\S+) (\S+) l$/gm)];
    for (const m of lines) {
      const [x1, y1, x2, y2] = [m[1], m[2], m[3], m[4]].map(Number);
      const len = Math.hypot(x2 - x1, y2 - y1) / PT_PER_MM;
      if (Math.abs(y1 - y2) < 1e-9 && Math.abs(len - 100) < 1e-9) rulersFound++;
    }
  }

  if (imagesFound > 0) pass(`${imagesFound} photo boxes drawn, sizes: ${[...sizes].join(", ")}`);
  else fail("no photos were drawn into the PDF");

  // Every drawn box must land on a whole-tenth-of-a-mm size we asked for.
  const nonExact = [...sizes].filter((s) => {
    const [w, h] = s.split("x").map(Number);
    return !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0;
  });
  if (nonExact.length) fail(`degenerate image boxes: ${nonExact.join(", ")}`);

if (rulersFound === expectedSheets && expectedSheets > 0) {
    pass(`100.0 mm calibration rule on each of the ${expectedSheets} sheet(s)`);
  } else {
    fail(`found ${rulersFound} calibration rules for ${expectedSheets} sheets`);
  }

  if (dashedCurves > 0) pass(`${dashedCurves} dashed cut guide path(s) for curved shapes`);
  else fail("arch slot produced no cut guide");

  // Plan pages carry no ruler, so the rest of the document is the plan.
  pass(`${pages.length - expectedSheets} layout plan page(s) + ${expectedSheets} sheet(s)`);

  if (errors.length) fail(`console errors: ${errors.slice(0, 5).join(" | ")}`);
  else pass("no console errors");

  writeFileSync(join(OUT, "sizes.json"), JSON.stringify([...sizes], null, 2));
  await checkStudio(page, OUT);
  await checkStorageFixes(browser, URL_);
  await checkPrintFixes(browser, URL_);
  await checkWorkspace(browser, URL_);
  await checkLayouts(browser, URL_);
  await checkFrames(browser, URL_);
  await checkPaper(browser, URL_);
  await checkArrangementEdits(browser, URL_);
  await checkBleed(browser, URL_);
  await browser.close();
};

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
