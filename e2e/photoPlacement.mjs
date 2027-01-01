import assert from "node:assert/strict";
import { TOUR_SEEN_KEY } from "./browser.mjs";

async function openJournal(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  await page.addInitScript((key) => {
    localStorage.setItem(key, "1");
    localStorage.setItem("cutsheet.mode", "journal");
  }, TOUR_SEEN_KEY);
  await page.goto(url);
  const button = (name) => page.getByRole("button", { name, exact: true });
  return { page, button, click: (name) => button(name).click() };
}

async function checkZoom(browser, url) {
  const { page, button, click } = await openJournal(browser, url);
  const first = (n) => page.getByLabel(`Journal page ${n}`, { exact: true }).locator(".slot").first();
  const zoom = page.getByLabel("Zoom", { exact: true });
  try {
    await click("Try the Amalfi Coast sample");
    await first(1).locator("canvas").waitFor();
    for (let i = 0; i < 3; i++) {
      await click("Full page · 80%");
      await click("7 mm washi");
    }
    await click("Hero at bottom");
    await first(1).click();
    assert.equal(await zoom.inputValue(), "1");
    await zoom.fill("1.75");
    await click("Resize frame");
    const edge = button("Resize right edge");
    await edge.hover();
    const { y, height } = await edge.boundingBox();
    await page.mouse.down();
    await page.mouse.move(100, y + height / 2, { steps: 4 });
    await page.mouse.up();
    assert.match(await page.locator(".studio-size").innerText(), /\b5 × 94 mm/);
    await click("Done");
    for (const expected of ["1", "1.75"]) {
      await first(2).click();
      assert.equal(await zoom.inputValue(), expected);
      await click("Swap");
      await first(1).click();
    }
    await first(1).click();
    await click("Reset frame width");
    assert.equal(await zoom.inputValue(), "1.75");
    await click("Done");
    await first(2).click();
    assert.equal(await zoom.inputValue(), "1");
    console.log("ok    repeated layout changes and swaps through a narrow frame preserve each photo's zoom");
  } finally {
    await page.close();
  }
}

async function checkHeroOrder(browser, url) {
  const { page, click } = await openJournal(browser, url);
  try {
    await click("3 above hero");
    // Red, green and blue across the top. Yellow in the bottom hero (slot S1).
    const colours = ["255,0,0", "0,255,0", "0,0,255", "255,255,0"];
    const images = await page.evaluate((colours) => colours.map((rgb) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 300;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = `rgb(${rgb})`;
      ctx.fillRect(0, 0, 300, 300);
      return canvas.toDataURL().split(",")[1];
    }), colours);
    await page.setInputFiles('input[type="file"]', images.map((encoded, i) => ({
      name: `photo-${i}.png`, mimeType: "image/png", buffer: Buffer.from(encoded, "base64"),
    })));
    const slots = page.locator(".spread-wrap .slot");
    for (let i = 0; i < colours.length; i++) {
      await page.locator(`.chip:has(img[alt="photo-${i}.png"])`).click();
      await slots.nth((i + 1) % 4).click();
    }
    for (const order of ["keep", "reverse"]) {
      await click("Arrange a trip");
      await page.getByLabel("Photo order").selectOption(order);
      await page.getByLabel("Maximum photos per spread").selectOption("1");
      await click("Arrange into 4 spreads");
      await click("Replace and arrange");
      await page.waitForFunction(() => document.querySelectorAll(".strip-item").length === 4 &&
        document.querySelectorAll(".strip-item canvas").length === 4);
      const actual = await page.locator(".strip-item canvas").evaluateAll((images) => images.map((c) => {
        const pixel = c.getContext("2d").getImageData(c.width / 2, c.height / 2, 1, 1).data;
        return pixel.slice(0, 3).join(",");
      }));
      assert.deepEqual(actual, order === "keep" ? colours : [...colours].reverse());
      await click("Undo");
      await slots.nth(3).locator("canvas").waitFor();
    }
    console.log("ok    keep and reverse order follow the top row then the bottom hero");
  } finally {
    await page.close();
  }
}

export async function checkArrangementEdits(browser, url) {
  await checkZoom(browser, url);
  await checkHeroOrder(browser, url);
}
