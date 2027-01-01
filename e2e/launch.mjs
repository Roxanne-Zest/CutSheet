import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { checkSandbox } from "./sandbox.mjs";

export async function checkLaunch(browser, url) {
  const brand = "Snip & Place";
  const errors = [];
  const remote = [];
  const studio = async () => {
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    p.on("pageerror", e => errors.push(e.message));
    p.on("request", req => {
      if (/^https?:/.test(req.url()) && new URL(req.url()).origin !== new URL(url).origin) remote.push(req.url());
    });
    p.setDefaultTimeout(12000);
    return p;
  };
  const original = await studio();
  const copy = await studio();
  const btn = (p, name) => p.getByRole("button", { name, exact: true });
  const click = (p, name) => btn(p, name).click();
  const download = async (p, name) => {
    const [job] = await Promise.all([p.waitForEvent("download"), click(p, name)]);
    assert.equal(await job.failure(), null);
    return job;
  };
  try {
    await original.goto(new URL("/welcome", url).href);
    assert.equal(await original.title(), brand);
    await original.getByText("2 A4 sheets · 0 photos turned").waitFor();
    await original.getByText("How do I move a journal to another browser?").click();
    await original.getByText("Back up journal", { exact: true }).waitFor();
    for (const width of [320, 390, 768, 1440]) {
      await original.setViewportSize({ width, height: 900 });
      assert.ok(await original.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "welcome width " + width);
    }
    await original.getByRole("checkbox", { name: "Rotate to fit" }).check();
    await original.getByText("1 A4 sheet · 6 photos turned").waitFor();
    assert.equal(await original.locator(".lr-paper image").count(), 12);
    await click(original, "Try the free sample");
    await original.locator(".journal-book[data-sample] .jb-leaf .slot canvas").first().waitFor();
    await click(original, "Print sheets");
    await click(original, "Print PDF");
    const sample = await download(original, "Download PDF");
    const samplePdf = await PDFDocument.load(await readFile(await sample.path()), { updateMetadata: false });
    assert.equal(samplePdf.getProducer(), brand);
    assert.equal(samplePdf.getPageCount(), 5);
    console.log("ok    welcome, mobile layout, rotation comparison and free sample match the four-page journal");

    await original.goto(new URL("/?open=journal", url).href);
    assert.equal(await original.title(), brand);
    await click(original, "Four grid");
    await original.setInputFiles('input[type="file"]', fileURLToPath(new URL("../public/studio/amalfi-1.jpg", import.meta.url)));
    await original.locator(".chip").first().click();
    await original.locator(".jb-leaf .slot").first().click();
    await original.locator(".jb-leaf .slot canvas").first().waitFor();
    await click(original, "Project options");
    await original.getByLabel("Project name").fill("My trip");
    const job = await download(original, "Back up journal");
    assert.equal(job.suggestedFilename(), "My-trip.snipplace");
    const backup = await readFile(await job.path());
    // Both file extensions share the original version 1 journal format.
    const v1 = Buffer.from("LR-JOURNAL\x01");
    assert.deepEqual(backup.subarray(0, v1.length), v1);

    // The second browser context starts with an unrelated local journal.
    await copy.goto(new URL("/?open=journal&licence=preview", url).href);
    const modal = copy.getByRole("dialog", { name: "Unlock your exports" });
    await modal.waitFor();
    await click(copy, "Close");
    await click(copy, "Project options");
    await copy.getByLabel("Project name").fill("Keep this one");
    // Playwright can bypass the picker filter, so also check what users can select.
    const picker = copy.getByLabel("Journal backup file");
    const accept = (await picker.getAttribute("accept")).split(",").map(ext => ext.trim());
    assert.ok(accept.includes(".snipplace") && accept.includes(".littlerule"));
    const restore = async (buffer) => {
      await picker.setInputFiles({
        name: "copy.littlerule", mimeType: "application/octet-stream", buffer,
      });
      await click(copy, "Restore as a copy");
    };
    await restore(backup.subarray(0, backup.length - 1));
    await copy.locator('.journal-transfer [role="alert"]').waitFor();
    assert.equal(await copy.getByLabel("Project name").inputValue(), "Keep this one");
    await click(copy, "Cancel");
    await restore(backup);
    await copy.locator(".jb-leaf .slot canvas").first().waitFor();
    assert.match(await btn(copy, "Project options").textContent(), /My trip \(restored\)/);
    await copy.reload();
    await modal.waitFor();
    await click(copy, "Close");
    await copy.locator(".jb-leaf .slot canvas").first().waitFor();
    await click(copy, "Project options");
    // Project options waits for IndexedDB before rendering the list.
    await copy.getByRole("dialog", { name: "Your project" }).waitFor();
    assert.equal(await copy.locator(".saved-journal").count(), 1);
    assert.match(await copy.locator(".saved-journal").innerText(), /Keep this one/);
    await click(copy, "Done");
    console.log("ok    .snipplace download, damaged file rejection and .littlerule restore in a fresh browser after reload");

    await click(copy, "Print sheets");
    await click(copy, "Print PDF");
    await click(copy, "Download PDF");
    await modal.waitFor();
    await click(copy, "Return to free preview");
    assert.equal(new URL(copy.url()).searchParams.has("licence"), false);
    const free = await download(copy, "Download PDF");
    assert.equal((await PDFDocument.load(await readFile(await free.path()))).getPageCount(), 2);
    assert.deepEqual(errors, []);
    assert.deepEqual(remote, []);
    console.log("ok    preview checks personal exports, preserves work and returns to the free editor with no remote requests");
    await checkSandbox(browser, backup);
  } finally {
    await original.close();
    await copy.close();
  }
}
