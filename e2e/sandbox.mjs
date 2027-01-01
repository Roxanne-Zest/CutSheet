import { openTools } from "./browser.mjs";
import assert from "node:assert/strict";
import { build, preview } from "vite";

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
  let revoked = false;
  page.on("pageerror", e => issues.push(e.message));
  page.on("download", d => downloads.push(d.suggestedFilename()));
  const click = name => page.getByRole("button", { name, exact: true }).click();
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
      if (action === "activate") return route.fulfill({ status: 201, json: { id, license_key: grant } });
      if (action === "deactivate") return route.fulfill({ status: 204 });
      if (revoked) return route.fulfill({ status: 404, json: {} });
      return route.fulfill({ json: { ...grant, activation: { id } } });
    });
    await page.goto(origin + "/?licence=preview&open=journal");
    const link = page.getByRole("link", { name: /Open test checkout/ });
    assert.equal(await link.getAttribute("href"), checkout);
    await page.getByLabel("Test licence key", { exact: true }).fill(key);
    await click("Activate");
    await page.getByText(/Test key verified/).waitFor();
    await page.reload();
    await page.getByText("Manage test licence").waitFor();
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
    await openTools(page);
    await page.getByRole("button", { name: "Sheet sizer", exact: true }).waitFor();
    assert.equal(await pdf.failure(), null);
    revoked = true;
    await click("Print PDF");
    await click("Download PDF");
    await page.getByRole("alert").filter({ hasText: /no longer valid/ }).waitFor();
    await click("Release this browser");
    await page.getByText(/Browser released/).waitFor();
    await link.waitFor();
    assert.deepEqual(actions, ["activate", "validate", "validate", "validate", "deactivate"]);
    assert.equal(downloads.length, 1);
    assert.deepEqual(issues, []);
    console.log("ok    simulated Polar activation survives reload, permits one PDF, blocks revoked key and releases browser");
  } finally {
    await page.close();
    await server.close();
  }
}
