/**
 * End-to-end check of the licences page: the notices are there to read, and
 * closing it either way puts keyboard focus back on the button that opened it.
 *
 * Run with a server up:  node e2e/licences.mjs [url]
 */
import { dismissTour, launch, openTools } from "./browser.mjs";

const URL_ = process.argv[2] ?? "http://localhost:5177/";

let failures = 0;
const check = (ok, msg) => {
  if (ok) return console.log(`ok    ${msg}`);
  console.error(`FAIL  ${msg}`);
  failures += 1;
  process.exitCode = 1;
};

const run = async () => {
  const browser = await launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });

  await page.goto(URL_, { waitUntil: "networkidle" });
  await dismissTour(page);
  await page.reload({ waitUntil: "networkidle" });

  const opener = page.getByRole("button", { name: "Licences", exact: true });
  const dialog = page.getByRole("dialog", { name: "Third-party licences" });
  const entry = (name) =>
    dialog.locator("details").filter({ has: page.locator("summary", { hasText: name }) });

  for (const [how, dismiss] of [
    ["Close", () => dialog.getByRole("button", { name: "Close" }).press("Enter")],
    ["Escape", () => page.keyboard.press("Escape")],
  ]) {
    await openTools(page);
    await opener.focus();
    await page.keyboard.press("Enter");
    await dialog.locator("details").first().waitFor();

    if (how === "Close") {
      const pako = entry(/^pako /);
      await pako.locator("summary").click();
      const text = await pako.locator("pre").innerText();
      check(/Permission is hereby granted, free of charge/.test(text), "pako shows its MIT notice");
      check(/Jean-loup Gailly and Mark Adler/.test(text), "pako shows its Zlib notice");
      for (const name of [/^jsbn /, /^OpenJPEG /]) {
        check((await entry(name).count()) === 1, `${name.source.slice(1).trim()} is listed`);
      }
    }

    await dismiss();
    await dialog.waitFor({ state: "detached" });
    // Focus lands a moment after the dialog goes, or never.
    const back = await page
      .waitForFunction(() => document.activeElement?.textContent.trim() === "Licences", null, {
        timeout: 2000,
      })
      .then(() => true, () => false);
    check(back, `${how} puts focus back on the Licences button`);
  }

  check(errors.length === 0, `no console errors${errors.length ? `: ${errors.join(" | ")}` : ""}`);
  await browser.close();
  console.log(failures === 0 ? "\nAll licence checks passed." : `\n${failures} check(s) failed.`);
};

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
