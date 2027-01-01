import assert from "node:assert/strict";
import { openTools } from "./browser.mjs";
import { readFile } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { build, preview } from "vite";

const sheetExport = "Download PDF at true size";
const cutExports = [
  ["PNG for Cricut Print Then Cut", "paid-cut.png"],
  ["SVG cut lines for Cricut", "paid-cricut-cut.svg"],
  ["Cricut — print image + cut line", "paid-cricut-print.png", "paid-cricut-cut.svg"],
  ["SVG artwork + cut", "paid-cut.svg"],
  ["PDF trim guide", "paid-cut.pdf"],
  ["PDF with Silhouette marks", "paid-cut-silhouette.pdf"],
];

// Load a real file in each tool. The bundled examples bypass licensing.
async function personalSticker(page) {
  const data = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 500;
    const ctx = canvas.getContext("2d");
    ctx.arc(250, 250, 150, 0, Math.PI * 2);
    ctx.fill();
    return canvas.toDataURL().split(",")[1];
  });
  return { name: "paid.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}

async function verifyFile(file) {
  assert.equal(await file.failure(), null);
  const data = await readFile(await file.path());
  const name = file.suggestedFilename();
  if (name.endsWith(".pdf")) {
    assert.equal((await PDFDocument.load(data)).getPageCount(), 1, name);
  } else if (name.endsWith(".png")) {
    assert.equal(data.subarray(0, 8).toString("hex"), "89504e470d0a1a0a", name);
    assert.ok(data.readUInt32BE(16) > 0 && data.readUInt32BE(20) > 0, name);
  } else {
    const svg = data.toString("utf8");
    assert.match(svg, /<path\b/);
    assert.equal(svg.includes("data:image/png"), name === "paid-cut.svg", name);
  }
}

// Build outside dist with dummy public identifiers. Intercept every licence
// request in this isolated browser. No test credentials or routes ship.
export async function checkSandbox(browser, backup) {
  const organization = "fe1f82a9-7019-4168-8815-58bc864ae4e4";
  const benefit = "53812811-edc3-49fc-9731-2d4c7e3d0881";
  const id = "d050251a-96cd-4052-9d93-b88f23de748c";
  const checkout = "https://sandbox.polar.sh/checkout/dummy";
  const key = "DUMMY-KEY";
  const grant = { status: "granted", organization_id: organization, benefit_id: benefit,
    limit_activations: 3, expires_at: null };
  const options = { logLevel: "error", build: { outDir: "e2e-out/sandbox" } };
  await build({ ...options, define: {
    "import.meta.env.VITE_POLAR_SANDBOX_ORGANIZATION_ID": JSON.stringify(organization),
    "import.meta.env.VITE_POLAR_SANDBOX_BENEFIT_ID": JSON.stringify(benefit),
    "import.meta.env.VITE_POLAR_SANDBOX_SLUG": JSON.stringify("dummy"),
    "import.meta.env.VITE_POLAR_SANDBOX_CHECKOUT_LINK": JSON.stringify(checkout),
  } });
  const server = await preview({ ...options, preview: { host: "127.0.0.1", port: 5188, open: false } });
  const origin = "http://127.0.0.1:" + server.httpServer.address().port;
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(10000);
  const actions = [];
  const issues = [];
  const downloads = [];
  let activationLabel;
  let revoked = false;
  let disconnected = false;
  page.on("pageerror", e => issues.push(e.message));
  page.on("download", d => downloads.push(d.suggestedFilename()));
  const click = name => page.getByRole("button", { name, exact: true }).click();
  const paid = async (name, ...files) => {
    const before = actions.length;
    const count = downloads.length;
    // The Cricut pair produces two downloads for a single validation.
    const expected = files.map(filename => page.waitForEvent("download", {
      predicate: file => file.suggestedFilename() === filename,
    }));
    const [, ...received] = await Promise.all([click(name), ...expected]);
    await Promise.all(received.map(verifyFile));
    assert.deepEqual(actions.slice(before), ["validate"], name);
    assert.equal(downloads.length, count + files.length, name);
  };
  const denied = async (name, error) => {
    const before = actions.length;
    const count = downloads.length;
    await click(name);
    const dialog = page.getByRole("dialog", { name: "Manage test licence" });
    await dialog.getByRole("alert").filter({ hasText: error }).waitFor();
    assert.deepEqual(actions.slice(before), ["validate"], name);
    assert.equal(downloads.length, count, name);
    const forget = dialog.getByRole("button", { name: "Forget local key only" });
    assert.equal(await forget.count(), revoked ? 1 : 0, "only a revoked key can be forgotten");
    if (disconnected) assert.ok(await dialog.getByRole("button", { name: "Check test key" }).isEnabled());
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
  };
  try {
    await page.route("**/*", async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) {
        issues.push("Unexpected external request to " + url.origin);
        return route.abort();
      }
      if (!url.pathname.startsWith("/api/")) return route.continue();
      const action = url.pathname.split("/").pop();
      actions.push(action);
      const body = request.postDataJSON();
      if (request.method() !== "POST" || body.key !== key || body.organization_id !== organization ||
          (action !== "activate" && body.activation_id !== id) ||
          (action === "validate" && body.benefit_id !== benefit)) issues.push("Incorrect " + action);
      if (action === "activate") {
        activationLabel = body.label;
        return route.fulfill({ status: 201, json: { id, license_key: grant } });
      }
      if (action === "deactivate") return route.fulfill({ status: 204 });
      if (disconnected) return route.abort("internetdisconnected");
      if (revoked) return route.fulfill({ status: 404, json: {} });
      return route.fulfill({ json: { ...grant, activation: { id } } });
    });
    // A visitor trying the new sample can export it without using an activation.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(origin + "/?licence=preview&open=weekend");
    const prompt = page.getByRole("dialog", { name: "Unlock your exports" });
    await prompt.waitFor();
    assert.ok(await prompt.evaluate(el => el.scrollWidth <= el.clientWidth));
    await click("Close");
    await page.locator(".jb-focus canvas").first().waitFor();
    await page.setViewportSize({ width: 1024, height: 768 });
    await click("Print preview");
    await click("Print PDF");
    const [sample] = await Promise.all([page.waitForEvent("download"), click("Download PDF")]);
    const samplePdf = await PDFDocument.load(await readFile(await sample.path()), { updateMetadata: false });
    assert.equal(samplePdf.getPageCount(), 3);
    assert.equal(samplePdf.getProducer(), "Snip & Place");
    assert.deepEqual(actions, []);
    assert.equal(downloads.length, 1);
    downloads.length = 0;
    console.log("ok    phone licence prompt fits and the weekend sample exports free in payment preview");

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(origin + "/?licence=preview&open=journal");
    const link = page.getByRole("link", { name: /Open test checkout/ });
    assert.equal(await link.getAttribute("href"), checkout);
    await page.getByLabel("Test licence key", { exact: true }).fill(key);
    await click("Activate");
    await page.getByText(/Test key verified/).waitFor();
    await page.reload();
    await page.getByText("Manage test licence").waitFor();
    assert.match(activationLabel, /^Snip & Place · [a-f0-9]{6}$/);
    await page.getByText(activationLabel, { exact: true }).waitFor();
    await click("Close");
    await click("Project options");
    await page.getByLabel("Journal backup file").setInputFiles({
      name: "copy.snipplace", mimeType: "application/octet-stream", buffer: backup,
    });
    await click("Restore as a copy");
    await page.locator(".jb-leaf .slot canvas").first().waitFor();
    await click("Print sheets");
    await click("Print PDF");
    const [pdf] = await Promise.all([page.waitForEvent("download"), click("Download PDF")]);
    assert.equal(await pdf.failure(), null);
    assert.deepEqual(actions, ["activate", "validate", "validate"]);
    const sticker = await personalSticker(page);
    await openTools(page);
    await click("Sheet sizer");
    await page.setInputFiles('input[type="file"]', sticker);
    const pixels = page.getByLabel("Distance in pixels", { exact: true });
    const size = page.getByLabel("Real size of the measured feature, in millimetres");
    await pixels.fill("300");
    await size.fill("24");
    assert.equal(await page.getByRole("button", { name: "Restore sample" }).count(), 0);
    disconnected = true;
    await denied(sheetExport, /reach the test service/);
    assert.equal(await pixels.inputValue(), "300");
    assert.equal(await size.inputValue(), "24");
    disconnected = false;
    await paid(sheetExport, "paid-png-true-size.pdf");
    console.log("ok    simulated outage blocks the export, preserves measurements and permits a Sheet sizer PDF on retry");

    await click("Cut path");
    await page.setInputFiles('input[type="file"]', sticker);
    await page.locator(".readout").filter({ hasText: "1 sticker found" }).waitFor();
    for (const format of cutExports) await paid(...format);
    assert.equal(downloads.length, 9);
    console.log("ok    each of six paid Cut path actions validates once and downloads the expected PDF, SVG or PNG files");

    revoked = true;
    for (const [name] of cutExports) await denied(name, /no longer valid/);
    await click("Sheet sizer");
    await denied(sheetExport, /no longer valid/);
    await click("Journal");
    const before = actions.length;
    await click("Print PDF");
    await click("Download PDF");
    await page.getByRole("alert").filter({ hasText: /no longer valid/ }).waitFor();
    await click("Release this browser");
    await page.getByText(/Browser released/).waitFor();
    await link.waitFor();
    assert.deepEqual(actions.slice(before), ["validate", "deactivate"]);
    assert.equal(downloads.length, 9);
    assert.deepEqual(issues, []);
    console.log("ok    simulated Polar activation survives reload, blocks all personal exports on revocation and releases browser");
  } finally {
    await page.close();
    await server.close();
  }
}
