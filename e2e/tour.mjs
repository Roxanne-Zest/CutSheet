/**
 * End-to-end check of the guided tour, against a real browser.
 *
 * The tour's whole value is that it walks the four tools in the right order
 * and points at controls that exist. Both of those are things only a browser
 * can confirm: the step list being in the right order proves nothing if the
 * spotlight lands on an empty rectangle, and the panels it visits render
 * different controls depending on whether a file has been dropped in.
 *
 * Run with a server up:  node e2e/tour.mjs [url]
 */
import { checkRecovery } from "./recovery.mjs";
import { checkLoading } from "./loading.mjs";
import { launch, openTools } from "./browser.mjs";

const URL_ = process.argv[2] ?? "http://localhost:5177/";

let failures = 0;
const fail = (msg) => {
  console.error(`FAIL  ${msg}`);
  failures += 1;
  process.exitCode = 1;
};
const pass = (msg) => console.log(`ok    ${msg}`);

/** The card, the step it is on, and the rectangle it is pointing at. */
const tourState = (page) =>
  page.evaluate(() => {
    const card = document.querySelector(".tour-card");
    if (!card) return null;
    const veil = document.querySelector(".tour-veil");
    const c = card.getBoundingClientRect();
    const v = veil && !veil.classList.contains("whole") ? veil.getBoundingClientRect() : null;
    return {
      step: card.getAttribute("data-tour-step"),
      count: card.querySelector(".tour-count")?.textContent?.trim(),
      title: card.querySelector("h3")?.textContent?.trim(),
      body: card.querySelector("p")?.textContent?.trim() ?? "",
      card: { x: c.x, y: c.y, w: c.width, h: c.height },
      spotlight: v ? { x: v.x, y: v.y, w: v.width, h: v.height } : null,
      mode: document.querySelector(".topbar .modes button.active")?.textContent?.trim(),
      view: { w: window.innerWidth, h: window.innerHeight },
    };
  });

const onScreen = (s) =>
  s.card.x >= 0 &&
  s.card.y >= 0 &&
  s.card.x + s.card.w <= s.view.w + 0.5 &&
  s.card.y + s.card.h <= s.view.h + 0.5;

const run = async (browser) => {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });

  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });

  // ---- a first visit opens the tour on its own
  await page.goto(URL_, { waitUntil: "networkidle" });
  await page.evaluate(() => {
    localStorage.clear();
    indexedDB.deleteDatabase("cutsheet");
  });
  await page.reload({ waitUntil: "networkidle" });

  await page.waitForSelector(".tour-card", { timeout: 8000 });
  const first = await tourState(page);
  if (first.step === "promise") pass("a first visit opens the tour by itself, on the promise");
  else fail(`first visit should open on the promise step, opened on ${first?.step}`);

  // ---- walk the whole thing, checking every step points somewhere real
  const seen = [];
  const modes = [];
  for (let n = 0; n < 40; n++) {
    // The step id changes the instant Next is pressed; switching tools,
    // rendering the panel and finding the anchor all happen after that. Give
    // the spotlight its chance to land before judging where it landed.
    await page
      .waitForFunction(
        () => {
          const veil = document.querySelector(".tour-veil");
          return veil && !veil.classList.contains("whole");
        },
        null,
        { timeout: 4000 },
      )
      .catch(() => {});
    const s = await tourState(page);
    if (!s) break;
    seen.push(s);
    if (s.mode && modes[modes.length - 1] !== s.mode) modes.push(s.mode);

    if (!onScreen(s)) {
      fail(`step ${s.step}: card is off screen at ${JSON.stringify(s.card)}`);
    }
    if (!s.spotlight) {
      fail(`step ${s.step}: nothing is spotlighted — the anchor was not on the page`);
    } else if (s.spotlight.w < 20 || s.spotlight.h < 12) {
      fail(`step ${s.step}: spotlight is a sliver, ${JSON.stringify(s.spotlight)}`);
    }

    const done = (await page.locator(".tour-card button.primary").innerText()) === "Done";
    await page.locator(".tour-card button.primary").click();
    if (done) break;
    await page.waitForFunction(
      (prev) =>
        document.querySelector(".tour-card")?.getAttribute("data-tour-step") !== prev,
      s.step,
      { timeout: 8000 },
    );
  }

  const total = Number(seen[0]?.count?.match(/of (\d+)/)?.[1] ?? 0);
  if (seen.length === total && total >= 8) {
    pass(`walked all ${total} steps, each with a spotlight on a real control`);
  } else {
    fail(`expected ${total} steps, walked ${seen.length}`);
  }

  // ---- it drove the tool switcher through all four, in order
  const expected = ["Reference card", "Sheet sizer", "Cut path", "Journal"];
  const visited = modes.filter((m, i) => m !== modes[i - 1]);
  if (expected.every((m) => visited.includes(m))) {
    pass(`the tour visited all four tools: ${visited.join(" → ")}`);
  } else {
    fail(`expected all four tools, visited ${visited.join(" → ")}`);
  }
  const order = visited.filter((m) => expected.includes(m));
  if (order.join(",") === expected.join(",")) {
    pass("and visited them in the order the switcher offers them, without doubling back");
  } else {
    fail(`out of order: ${order.join(" → ")}`);
  }

  // ---- the reference card comes before any other tool
  const firstTool = visited.find((m) => expected.includes(m));
  if (firstTool === "Reference card") {
    pass("the reference card is the first tool shown — calibrate before anything else");
  } else {
    fail(`the tour should start at the reference card, started at ${firstTool}`);
  }

  // ---- Done closed it, and it does not come back on its own
  if ((await page.locator(".tour-card").count()) === 0) pass("Done closes the tour");
  else fail("the tour is still open after Done");

  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector(".topbar");
  await page.waitForTimeout(600);
  if ((await page.locator(".tour-card").count()) === 0) {
    pass("it does not open again on the next visit — it is an offer, not a gate");
  } else {
    fail("the tour reopened itself after being seen");
  }

  // ---- the Tour button is the way back in, and it gives the tool back
  await openTools(page);
  await page.locator('.topbar .modes button:has-text("Sheet sizer")').click();
  await page.waitForSelector(".sizer-stage");
  await page.locator('[data-tour="replay"]').click();
  await page.waitForSelector(".tour-card");
  pass("the Tour button reopens it");

  // It switches tools as it goes, so by the last step it is somewhere else.
  for (let n = 0; n < 40; n++) {
    const label = await page.locator(".tour-card button.primary").innerText();
    await page.locator(".tour-card button.primary").click();
    if (label === "Done") break;
    await page.waitForTimeout(60);
  }
  await page.waitForFunction(() => !document.querySelector(".tour-card"));
  const handedBack = await page
    .locator(".topbar .modes button.active")
    .innerText();
  if (handedBack === "Sheet sizer") {
    pass("finishing the tour puts you back on the tool you started it from");
  } else {
    fail(`the tour left you on ${handedBack}, not the Sheet sizer you opened it from`);
  }

  await page.locator('[data-tour="replay"]').click();
  await page.waitForSelector(".tour-card");

  // ---- Escape closes it
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector(".tour-card"));
  pass("Escape closes it");

  // ---- the arrow keys walk it
  await page.locator('[data-tour="replay"]').click();
  await page.waitForSelector(".tour-card");
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(
    () => document.querySelector(".tour-card")?.getAttribute("data-tour-step") !== "promise",
  );
  const second = await tourState(page);
  await page.keyboard.press("ArrowLeft");
  await page.waitForFunction(
    (prev) => document.querySelector(".tour-card")?.getAttribute("data-tour-step") !== prev,
    second.step,
  );
  const backAgain = await tourState(page);
  if (backAgain.step === "promise") pass("the arrow keys step forward and back");
  else fail(`arrow keys misbehaved, landed on ${backAgain.step}`);
  await page.keyboard.press("Escape");

  // ---- on a phone-width window the card pins to the bottom and stays readable
  await page.setViewportSize({ width: 420, height: 860 });
  await page.locator('[data-tour="replay"]').click();
  await page.waitForSelector(".tour-card");
  const phone = await page.evaluate(() => {
    const c = document.querySelector(".tour-card");
    const r = c.getBoundingClientRect();
    return {
      sheet: c.classList.contains("sheet"),
      bottomGap: window.innerHeight - r.bottom,
      left: r.x,
      right: window.innerWidth - r.right,
    };
  });
  if (phone.sheet && phone.bottomGap > 0 && phone.left >= 0 && phone.right >= 0) {
    pass("at phone width the card pins to the bottom and fits the screen");
  } else {
    fail(`phone layout wrong: ${JSON.stringify(phone)}`);
  }
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1600, height: 1000 });

  // ---- the steps say the things that matter
  const text = seen.map((s) => `${s.title} ${s.body}`).join(" ").toLowerCase();
  for (const [what, re] of [
    ["printing at 100%", /100\s*%/],
    ["measuring the rule", /100\.0 mm|100 mm rule|measure/],
    ["width being the whole image", /width is how wide the entire image/],
  ]) {
    if (re.test(text)) pass(`the tour says the thing about ${what}`);
    else fail(`the tour never mentions ${what}`);
  }

  if (errors.length) fail(`console errors: ${errors.join(" | ")}`);
  else pass("no console errors");

  // Vite's dev server serves source files individually. The chunk checks
  // apply to the production build served in CI and by npm run preview.
  if (await page.locator('script[type="module"][src^="/assets/"]').count()) {
    await checkLoading(browser, URL_);
    await checkRecovery(browser, URL_);
  }
  console.log(failures === 0 ? "\nAll tour checks passed." : `\n${failures} check(s) failed.`);
};

// Never leave the browser process running after a failed assertion. CI
// must receive the failure and logs even if a request is still pending.
const browser = await launch();
try {
  await run(browser);
} finally {
  await browser.close();
}
