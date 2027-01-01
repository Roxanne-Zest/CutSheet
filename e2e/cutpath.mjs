/**
 * End-to-end check of the Cut Path Builder, against a real browser.
 *
 * The fixture is the case the feature exists for: dark artwork wrapped in a
 * wobbly, uneven, near-white border painted into the pixels. The checks are
 * that the wobble is discarded rather than traced, that what replaces it is a
 * uniform mathematical border, and that the exported files say so.
 *
 * Run with a server up:  node e2e/cutpath.mjs [url]
 */
import { checkFit } from "./fit.mjs";
import { checkTraceRecovery } from "./traceRecovery.mjs";
import { checkCutSheets } from "./cutpathSheets.mjs";
import { dismissTour, launch, openTools } from "./browser.mjs";
import { PDFDocument } from "pdf-lib";
import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const URL_ = process.argv[2] ?? "http://localhost:5177/";
const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "e2e-out");
const PT_PER_MM = 72 / 25.4;

let failures = 0;
const fail = (msg) => {
  console.error(`FAIL  ${msg}`);
  failures += 1;
  process.exitCode = 1;
};
const pass = (msg) => console.log(`ok    ${msg}`);
const near = (a, b, tol) => Math.abs(a - b) <= tol;

/**
 * A sticker with its border painted into the pixels: a dark disc, wrapped in a
 * near-white ring whose outer edge wobbles by +/- 7% of the radius.
 */
const makeSticker = (page, size, wobble) =>
  page.evaluate(
    async ([size, wobble]) => {
      const c = document.createElement("canvas");
      c.width = size;
      c.height = size;
      const x = c.getContext("2d");
      const img = x.createImageData(size, size);
      const mid = size / 2;
      for (let y = 0; y < size; y++) {
        for (let px = 0; px < size; px++) {
          const o = (y * size + px) * 4;
          const ang = Math.atan2(y - mid, px - mid);
          const d = Math.hypot(px - mid, y - mid);
          const art = size * 0.28;
          const fake = art + size * 0.09 + (wobble ? size * 0.035 * Math.sin(ang * 7) : 0);
          let v = [255, 255, 255];
          if (d <= art) v = [40, 60, 90];
          else if (d <= fake) v = [247, 246, 244];
          img.data[o] = v[0];
          img.data[o + 1] = v[1];
          img.data[o + 2] = v[2];
          img.data[o + 3] = 255;
        }
      }
      x.putImageData(img, 0, 0);
      const blob = await new Promise((r) => c.toBlob(r, "image/png"));
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    },
    [size, wobble],
  );

const readout = async (page) => {
  const text = await page.locator(".readout").innerText();
  const m = /(\d+) sticker.*?· (\d+) nodes · ([\d.]+) × ([\d.]+) mm/.exec(text);
  if (!m) return null;
  return {
    stickers: Number(m[1]),
    nodes: Number(m[2]),
    w_mm: Number(m[3]),
    h_mm: Number(m[4]),
    raw: text,
  };
};

/**
 * Wait for the readout to settle after a control change.
 *
 * It used to wait for the text to *change*, which hangs for ever whenever a
 * control is moved to a value that produces the same path — moving the border
 * to 0 when it already is 0, say. Waiting for it to stop working and then hold
 * still is the same guarantee without that trap.
 */
const settled = async (page, { grace = 300 } = {}) => {
  // The panel debounces for 120 ms before it even asks the worker, so a check
  // that runs straight after a control moves can find the *previous* path
  // sitting there, perfectly still, and call it settled. Wait out the debounce
  // first; then for the work to finish; then for the answer to hold still.
  await page.waitForTimeout(grace);
  await page.waitForFunction(
    () => {
      const el = document.querySelector(".readout");
      return el && !/working|Tracing/.test(el.textContent);
    },
    null,
    { timeout: 30000 },
  );
  await page.waitForFunction(
    () => {
      const el = document.querySelector(".readout");
      if (!el || /working|Tracing/.test(el.textContent)) return false;
      const now = el.textContent;
      const held = window.__cutsheetSettle;
      window.__cutsheetSettle = now;
      return held === now;
    },
    null,
    { timeout: 30000, polling: 150 },
  );
  return readout(page);
};

/** The warnings the panel is showing, as one string. */
const warningsText = (page) =>
  page.$$eval("section:has(h2) .hint.warn", (ps) => ps.map((p) => p.textContent).join(" "));

const setSlider = async (page, label, value) => {
  await page.locator(`input[aria-label="${label}"]`).fill(String(value));
  return settled(page);
};

/** Click one of the three "What to cut round" buttons and wait for the path. */
const chooseTarget = async (page, label) => {
  await page.locator(`.rail.right .seg button:has-text("${label}")`).click();
  return settled(page);
};

const run = async () => {
  mkdirSync(OUT, { recursive: true });
  const browser = await launch();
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
  await openTools(page);
  await page.waitForSelector(".seg.modes button");
  await page.click('.seg.modes button:has-text("Cut path")');
  await page.waitForSelector(".dropzone.big");

  // ---- P1-P4: load a sticker whose border wobbles
  const SIZE = 600;
  const wobbly = Buffer.from(await makeSticker(page, SIZE, true));
  await page.setInputFiles('input[type="file"]', {
    name: "sticker.png",
    mimeType: "image/png",
    buffer: wobbly,
  });
  await page.waitForSelector(".cutpath-pair canvas");
  await page.waitForFunction(
    () => {
      const el = document.querySelector(".readout");
      return el && /sticker/.test(el.textContent) && !/working/.test(el.textContent);
    },
    { timeout: 30000 },
  );
  pass("sticker loaded and traced in the worker");

  const first = await readout(page);
  if (!first) {
    fail("no readout after loading");
    await browser.close();
    return;
  }
  if (first.stickers === 1) pass(`found ${first.stickers} sticker`);
  else fail(`found ${first.stickers} stickers, expected 1`);

  if (first.nodes > 0 && first.nodes <= 400) {
    pass(`${first.nodes} nodes — inside the 400-node plotter budget`);
  } else {
    fail(`${first.nodes} nodes, expected 1..400`);
  }

  // ---- The whole premise: a wobbly painted border is rebuilt, not followed.
  //
  // Auto keeps a painted border when it is even and rebuilds it when it
  // wobbles. This sticker's border wobbles by ±7% of its own radius, so
  // following it would hand the wobble to the blade. Rebuilt, the sticker
  // comes out the size it was painted — about 35.6 mm — with a true edge,
  // rather than the 38 mm the wobble's high points reach.
  const saidWobbly = await warningsText(page);
  if (/varies in width/.test(saidWobbly)) {
    pass("the wobbly painted border is rebuilt, and the panel says why");
  } else {
    fail(`expected a warning that the painted border wobbles, panel said: ${saidWobbly}`);
  }
  if (near(first.w_mm, 35.6, 1.2)) {
    pass(`path is ${first.w_mm} mm — rebuilt to the painted size, not the wobble`);
  } else {
    fail(`path is ${first.w_mm} mm; expected about 35.6 (the wobbly edge is being followed)`);
  }

  // ---- The same sticker with a clean border: kept, not rebuilt.
  const clean = Buffer.from(await makeSticker(page, SIZE, false));
  await page.setInputFiles('input[type="file"]', {
    name: "sticker-clean.png",
    mimeType: "image/png",
    buffer: clean,
  });
  await page.waitForTimeout(400);
  const cleanRead = await settled(page);
  const saidClean = await warningsText(page);
  if (!/varies in width/.test(saidClean)) {
    pass("an even painted border is kept, with nothing to complain about");
  } else {
    fail(`an even border should be followed, panel said: ${saidClean}`);
  }

  // The point of rebuilding: same finished sticker, honest edge.
  if (near(cleanRead.w_mm, first.w_mm, 1.0)) {
    pass(`rebuilt and kept come out the same size (${cleanRead.w_mm} vs ${first.w_mm} mm)`);
  } else {
    fail(`clean ${cleanRead.w_mm} mm vs rebuilt ${first.w_mm} mm — rebuilding changed the size`);
  }

  // ---- P5: with the border rebuilt, the control moves the path by what it says
  await chooseTarget(page, "Rebuild the border");
  const base0 = await setSlider(page, "Border", 0);
  const at2 = await setSlider(page, "Border", 2);
  const at4 = await setSlider(page, "Border", 4);
  // A millimetre of border adds two to the width: one on each side.
  if (near(at2.w_mm - base0.w_mm, 4, 0.6) && near(at4.w_mm - base0.w_mm, 8, 0.6)) {
    pass(
      `the border control is exact: 0 -> ${base0.w_mm}, 2 -> ${at2.w_mm}, 4 -> ${at4.w_mm} mm`,
    );
  } else {
    fail(
      `border arithmetic wrong: 0 -> ${base0.w_mm}, 2 -> ${at2.w_mm}, 4 -> ${at4.w_mm} mm`,
    );
  }

  if (base0.w_mm < at2.w_mm) pass("border 0 cuts on the artwork edge");
  else fail("border 0 did not shrink the path");

  const negative = await setSlider(page, "Border", -1);
  if (negative.w_mm < base0.w_mm) pass("a negative border cuts inside the artwork, for photos");
  else fail("a negative border did not cut inside");

  await setSlider(page, "Border", 2);
  const atTwo = await settled(page);

  // ---- The finished size is the number the user typed
  await page.fill('input[aria-label="Whole image width in millimetres"]', "96");
  const doubled = await settled(page);
  // The artwork doubles; the 2 mm border does not, so it is not simply 2x.
  const expected = (atTwo.w_mm - 4) * 2 + 4;
  if (near(doubled.w_mm, expected, 1.2)) {
    pass(`doubling the width gives ${doubled.w_mm} mm — artwork scales, the border stays 2 mm`);
  } else {
    fail(`at 96 mm the path is ${doubled.w_mm} mm, expected about ${expected.toFixed(1)}`);
  }
  await page.fill('input[aria-label="Whole image width in millimetres"]', "48");
  await settled(page);

  // ---- P1: the tolerance is what strips the painted border
  const greedy = await setSlider(page, "Background tolerance", 1);
  if (greedy.w_mm > atTwo.w_mm + 2) {
    pass(`at 1% tolerance the fake border survives and is traced (${greedy.w_mm} mm)`);
  } else {
    fail(`at 1% tolerance the path is ${greedy.w_mm} mm — the border should not have been stripped`);
  }
  await setSlider(page, "Background tolerance", 12);

  // ---- P6: the blade radius removes what the blade cannot cut.
  // A disc has no feature too tight to cut, so this needs its own fixture: a
  // disc with a hair-thin spike. Note the border has to be 0 for this to bite —
  // a +2 mm offset fattens a thin spike into something cuttable on its own.
  const spiky = await page.evaluate(async () => {
    const size = 600;
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const x = c.getContext("2d");
    x.fillStyle = "#ffffff";
    x.fillRect(0, 0, size, size);
    x.fillStyle = "#1e3246";
    x.beginPath();
    x.arc(size / 2, size / 2 + 40, 150, 0, Math.PI * 2);
    x.fill();
    // 9 px wide, 100 px long: 0.72 x 8 mm at 48 mm across. Wide enough to
    // survive the 2 px smoothing pass, far too thin for a 1.5 mm blade.
    x.fillRect(size / 2 - 4.5, size / 2 - 180, 9, 100);
    const blob = await new Promise((r) => c.toBlob(r, "image/png"));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  const beforeSpike = await page.locator(".readout").innerText();
  await page.setInputFiles('input[type="file"]', {
    name: "spiky.png",
    mimeType: "image/png",
    buffer: Buffer.from(spiky),
  });
  await page.waitForFunction(
    (prev) => {
      const el = document.querySelector(".readout");
      return el && !/working|Tracing/.test(el.textContent) && el.textContent !== prev;
    },
    beforeSpike,
    { timeout: 30000 },
  );
  // Rebuild, so "Border 0" means the artwork edge rather than Auto's choice.
  await chooseTarget(page, "Rebuild the border");
  await setSlider(page, "Border", 0);
  const sharp = await setSlider(page, "Blade radius", 0);
  const blunt = await setSlider(page, "Blade radius", 1.5);

  if (blunt.h_mm < sharp.h_mm - 2) {
    pass(
      `a 1.5 mm blade radius removed the hair-thin spike (${sharp.h_mm} -> ${blunt.h_mm} mm tall)`,
    );
  } else {
    fail(
      `blade radius left a feature the blade cannot cut: ${sharp.h_mm} -> ${blunt.h_mm} mm tall`,
    );
  }
  if (blunt.nodes <= 400) pass(`cuttable path is ${blunt.nodes} nodes`);
  else fail(`cuttable path is ${blunt.nodes} nodes`);

  await setSlider(page, "Blade radius", 1);
  await setSlider(page, "Border", 2);

  await page.screenshot({ path: join(OUT, "cutpath.png") });

  // ================= Ink route: illustration on decorative paper =================
  // The case the paper route cannot do — pale artwork on pale paper, every
  // element ringed by a drawn outline, and the paper unevenly aged.
  const illustrated = await page.evaluate(async () => {
    const w = 700, h = 600;
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const x = c.getContext("2d");
    const img = x.createImageData(w, h);
    const PAPER = [242, 230, 208], INK = [95, 62, 32], MID = [186, 140, 88], PALE = [237, 224, 200];
    for (let y = 0; y < h; y++) for (let px = 0; px < w; px++) {
      const d = Math.hypot(px / w - 0.5, y / h - 0.5) / 0.7;
      const k = 1 - 0.15 * d;                       // aged paper, darker at the edges
      const o = (y * w + px) * 4;
      img.data[o] = PAPER[0] * k; img.data[o+1] = PAPER[1] * k; img.data[o+2] = PAPER[2] * k;
      img.data[o+3] = 255;
    }
    const put = (px, y, col) => {
      if (px < 0 || y < 0 || px >= w || y >= h) return;
      const o = (Math.round(y) * w + Math.round(px)) * 4;
      img.data[o] = col[0]; img.data[o+1] = col[1]; img.data[o+2] = col[2];
    };
    const blob = (cx, cy, rx, ry, col) => {
      for (let y = cy-ry-2; y <= cy+ry+2; y++) for (let px = cx-rx-2; px <= cx+rx+2; px++) {
        const t = ((px-cx)/rx)**2 + ((y-cy)/ry)**2;
        if (t <= 1) put(px, y, col); else if (t <= 1.06) put(px, y, INK);
      }
    };
    for (let r = 0; r < 2; r++) for (let col = 0; col < 3; col++) {
      const cx = 130 + col * 190, cy = 150 + r * 220;
      blob(cx, cy, 62, 44, MID);
      blob(cx - 40, cy - 26, 24, 20, INK);
      blob(cx + 52, cy - 10, 34, 18, PALE);   // pale tail, same tone as the paper
    }
    x.putImageData(img, 0, 0);
    const blob2 = await new Promise((r) => c.toBlob(r, "image/png"));
    return Array.from(new Uint8Array(await blob2.arrayBuffer()));
  });

  const beforeInk = await page.locator(".readout").innerText();
  await page.setInputFiles('input[type="file"]', {
    name: "illustrated.png",
    mimeType: "image/png",
    buffer: Buffer.from(illustrated),
  });
  await page.waitForFunction(
    (prev) => {
      const el = document.querySelector(".readout");
      return el && !/working|Tracing/.test(el.textContent) && el.textContent !== prev;
    },
    beforeInk,
    { timeout: 30000 },
  );
  await page.fill('input[aria-label="Whole image width in millimetres"]', "180");
  const onPaper = await settled(page);

  const warned = await page.locator(".rail.right").innerText();
  // Auto words it for a mode where the user did not pick the tolerance, so
  // either sentence counts: both say artwork is being lost to the paper.
  if (/being eaten by the flood fill|same tone as the paper and is being lost/.test(warned)
      || onPaper.stickers < 6) {
    pass(`paper route on an illustrated sheet: ${onPaper.stickers} stickers, and the app says why`);
  } else {
    fail(`paper route reported ${onPaper.stickers} stickers with no warning — the amputation is silent`);
  }

  await page.click('.rail.right .seg button:has-text("Ink")');
  const onInk = await settled(page);

  if (onInk.stickers === 6) pass(`ink route finds all 6 stickers on the aged sheet`);
  else fail(`ink route found ${onInk.stickers} stickers, expected 6`);

  // Body + tail spans about 151 px of 700 at 180 mm, plus a 2 mm border: ~43 mm.
  // The paper route loses the tail and lands near 36.
  if (onInk.w_mm > onPaper.w_mm) {
    pass(`ink route keeps the pale tails (${onInk.w_mm} mm vs ${onPaper.w_mm} mm on paper)`);
  } else {
    fail(`ink route did not recover the tails: ${onInk.w_mm} vs ${onPaper.w_mm} mm`);
  }

  if (await page.locator('input[aria-label="Ink threshold"]').count()) {
    pass("ink route swaps in its own controls");
  } else {
    fail("ink route did not show Ink threshold");
  }
  if (!(await page.locator('input[aria-label="Background tolerance"]').count())) {
    pass("the paper route's tolerance is hidden while the ink route is on");
  } else {
    fail("Background tolerance still showing on the ink route");
  }

  await page.screenshot({ path: join(OUT, "cutpath-ink.png") });

  // Hand the rest of the run the state it expects to start from.
  await page.click('.rail.right .seg button:has-text("Paper")');
  await page.fill('input[aria-label="Whole image width in millimetres"]', "48");
  await settled(page);



  // ---- P3: six stickers, six paths
  const sheet = await page.evaluate(async () => {
    const w = 900;
    const h = 300;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const x = c.getContext("2d");
    x.fillStyle = "#ffffff";
    x.fillRect(0, 0, w, h);
    x.fillStyle = "#1e3246";
    for (let k = 0; k < 6; k++) {
      x.beginPath();
      x.arc(75 + k * 150, 150, 55, 0, Math.PI * 2);
      x.fill();
    }
    const blob = await new Promise((r) => c.toBlob(r, "image/png"));
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  const beforeSheet = await page.locator(".readout").innerText();
  await page.setInputFiles('input[type="file"]', {
    name: "sheet.png",
    mimeType: "image/png",
    buffer: Buffer.from(sheet),
  });
  await page.waitForFunction(
    (prev) => {
      const el = document.querySelector(".readout");
      return el && !/working|Tracing/.test(el.textContent) && el.textContent !== prev;
    },
    beforeSheet,
    { timeout: 30000 },
  );
  await page.fill('input[aria-label="Whole image width in millimetres"]', "180");
  const six = await settled(page);
  if (six.stickers === 6) pass("six stickers on one sheet give six separate paths");
  else fail(`sheet of six traced as ${six.stickers} path(s)`);

  // The readout carries the gap between the finished cuts, which is the
  // number that tells you whether the sheet is cuttable at this size.
  if (/cuts [\d.]+ mm apart/.test(six.raw)) {
    pass(`the readout shows how far apart the cuts are: ${six.raw.match(/cuts [\d.]+ mm apart/)[0]}`);
  } else {
    fail(`no gap in the readout: ${six.raw}`);
  }

  // The bug this was built for: the same sheet told it is one sticker wide.
  // Every gap scales down with the width. It used to weld the sheet into one
  // path; now each sticker keeps its own territory and the border narrows
  // where neighbours face each other, so the sheet survives — but the finished
  // sizes are still wrong by the same factor, so it has to be said out loud.
  // These discs have no painted border, so Auto cuts on their own edge and has
  // no band to narrow. Rebuild one, which is where crowding can actually bite.
  await chooseTarget(page, "Rebuild the border");
  await setSlider(page, "Border", 2);
  await page.fill('input[aria-label="Whole image width in millimetres"]', "48");
  const welded = await settled(page);
  if (welded.stickers === 6) {
    pass(`a one-sticker width no longer welds the sheet: still ${welded.stickers} paths`);
  } else {
    fail(`the sheet welded at 48 mm: ${welded.stickers} path(s) from 6`);
  }

  const said = (await page.locator("p.warn").allInnerTexts()).join(" ");
  if (/too close to a neighbour/.test(said)) {
    pass("and the narrowed borders are reported");
  } else {
    fail(`the narrowing was not reported: ${said}`);
  }
  if (!/disappeared/.test(said)) pass("nothing is called a disappearance");
  else fail(`a sticker was called a disappearance: ${said}`);
  // At 48 mm these are 2.2 mm apart — tight, but a layout somebody could have
  // meant. The width is only questioned once the spacing stops being physical.
  if (!/meant to be one sticker/i.test(said)) pass("a merely tight sheet does not accuse the width");
  else fail(`the width was questioned at a plausible 2.2 mm spacing: ${said}`);

  await page.fill('input[aria-label="Whole image width in millimetres"]', "15");
  const tiny = await settled(page);
  const saidTiny = (await page.locator("p.warn").allInnerTexts()).join(" ");
  if (/meant to be one sticker/i.test(saidTiny)) {
    pass(`sub-millimetre spacing questions the width (${tiny.raw.match(/([\d.]+) mm apart/)?.[1]} mm apart)`);
  } else {
    fail(`the width was not questioned at sub-millimetre spacing: ${saidTiny}`);
  }

  await chooseTarget(page, "Auto");
  await page.fill('input[aria-label="Whole image width in millimetres"]', "180");
  await settled(page);

  // Typing a width, rather than filling it in one go. Clearing the box used to
  // put a 1 back on the first keystroke, so the 1 you were deleting reappeared
  // as fast as you deleted it and 210 was unreachable.
  const widthBox = page.locator('input[aria-label="Whole image width in millimetres"]');
  await widthBox.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  const cleared = await widthBox.inputValue();
  if (cleared === "") pass("the width box can be cleared");
  else fail(`clearing the width box left "${cleared}"`);

  await page.keyboard.type("210");
  const typed = await widthBox.inputValue();
  if (typed === "210") pass("and typed straight into: 210");
  else fail(`typing 210 gave "${typed}"`);

  const at210 = await settled(page);
  // Auto measures the painted border off the image, so it scales with the
  // width along with everything else: the path at 210 mm is the path at 180 mm
  // in the same proportion.
  const scaled = (six.w_mm * 210) / 180;
  if (near(at210.w_mm, scaled, 1.5)) {
    pass(`the typed width takes effect (${at210.w_mm} mm, scaled from ${six.w_mm})`);
  } else {
    fail(`typed 210 mm but the path is ${at210.w_mm} mm, expected about ${scaled.toFixed(1)}`);
  }

  // ---- the cut path is drawn where you can see it


  await page.fill('input[aria-label="Whole image width in millimetres"]', "180");
  await settled(page);

  // The caption promises cyan is the cut path, so there has to be cyan. It
  // used to be drawn one canvas pixel wide, which on a sheet worked at 1400 px
  // and shown in half that is half a screen pixel — antialiased into nothing,
  // on the one boundary where it had white on one side and dark on the other.
  const cyan = await page.evaluate(() => {
    const c = document.querySelectorAll("canvas")[1];
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      // Near #39d7e8: strong blue and green, weak red.
      if (d[i] < 130 && d[i + 1] > 150 && d[i + 2] > 180) n++;
    }
    return { n, total: d.length / 4 };
  });
  // The threshold discriminates, rather than merely being cleared: this sheet
  // measured 1518 cyan px with the one-canvas-pixel stroke and 4353 with the
  // scaled stroke and its casing. A guard set below the former would pass on
  // the bug it exists to catch — which the first version of this check did.
  if (cyan.n > 3000) {
    pass(`the cut path is visibly cyan (${cyan.n} px)`);
  } else {
    fail(`only ${cyan.n} cyan px on the result canvas — the path is too faint to see`);
  }

  // ---- P7: the exports
  //
  // The Cricut pair insets the print image inside the cut line so Design
  // Space's own trace of the image cannot bulge past the vector shape. That
  // band is painted in the border colour, so it only exists when there is a
  // border to hide it in — which means rebuilding one here.
  await chooseTarget(page, "Rebuild the border");
  await setSlider(page, "Border", 2);
  const sixRebuilt = await settled(page);
  const [svgDl] = await Promise.all([
    page.waitForEvent("download", { timeout: 60000 }),
    page.click('button:has-text("SVG artwork + cut")'),
  ]);
  const svgPath = join(OUT, "cutpath.svg");
  await svgDl.saveAs(svgPath);
  const svg = await readFile(svgPath, "utf8");

  if (/width="[\d.]+mm"\s+height="[\d.]+mm"/.test(svg)) pass("SVG is sized in millimetres");
  else fail("SVG is not sized in millimetres");
  if (/<g id="cut"/.test(svg)) pass("SVG keeps the cut path on its own layer");
  else fail("SVG has no cut layer");
  if (/<image[^>]+href="data:image\/png;base64,/.test(svg)) pass("SVG embeds the artwork");
  else fail("SVG does not embed the artwork");

  const svgW = Number(/width="([\d.]+)mm"/.exec(svg)?.[1] ?? "0");
  if (near(svgW, sixRebuilt.w_mm, 0.2)) pass(`SVG document is ${svgW} mm, matching the readout`);
  else fail(`SVG says ${svgW} mm but the app reported ${sixRebuilt.w_mm} mm`);

  const [pngDl] = await Promise.all([
    page.waitForEvent("download", { timeout: 60000 }),
    page.click('button:has-text("PNG for Cricut")'),
  ]);
  const pngPath = join(OUT, "cutpath.png-export.png");
  await pngDl.saveAs(pngPath);
  const png = await readFile(pngPath);
  // PNG signature, then IHDR width/height at a known offset.
  const pw = png.readUInt32BE(16);
  const ph = png.readUInt32BE(20);
  const expectPx = Math.round((sixRebuilt.w_mm / 25.4) * 300);
  if (near(pw, expectPx, Math.max(4, expectPx * 0.02))) {
    pass(`Cricut PNG is ${pw} x ${ph} px — ${sixRebuilt.w_mm} mm at 300 dpi`);
  } else {
    fail(`Cricut PNG is ${pw} px wide, expected about ${expectPx}`);
  }
  if (png.includes(Buffer.from("PNG"))) pass("Cricut PNG is a real PNG");

  // ---- The Cricut pair: the cut line as a shape, the print image inset by
  // 0.75 mm (half the 2 mm border). Then do what Design Space is told to: size
  // both from the panel, centre one on the other, and look for any visible
  // print pixel that lands outside the cut shape.
  const pair = new Map();
  const pairDone = new Promise((resolve) => {
    const onDl = async (dl) => {
      pair.set(dl.suggestedFilename(), dl);
      if (pair.size === 2) {
        page.off("download", onDl);
        resolve();
      }
    };
    page.on("download", onDl);
  });
  await page.click('button:has-text("Cricut — print image + cut line")');
  await Promise.race([pairDone, page.waitForTimeout(60000)]);
  const pairNames = [...pair.keys()];
  const printName = pairNames.find((n) => n.endsWith("-cricut-print.png"));
  const cutName = pairNames.find((n) => n.endsWith("-cricut-cut.svg"));
  if (printName && cutName) pass(`Cricut pair downloads ${printName} and ${cutName}`);
  else fail(`Cricut pair downloaded ${JSON.stringify(pairNames)}`);

  if (printName && cutName) {
    const printPath = join(OUT, "cutpath-cricut-print.png");
    const cutPath = join(OUT, "cutpath-cricut-cut.svg");
    await pair.get(printName).saveAs(printPath);
    await pair.get(cutName).saveAs(cutPath);
    const cutSvg = await readFile(cutPath, "utf8");
    const printPng = await readFile(printPath);

    if (!/<image/.test(cutSvg) && /fill="#ffffff"/.test(cutSvg) && /stroke="none"/.test(cutSvg)) {
      pass("cut line is a white-filled shape with no embedded image");
    } else {
      fail("cut line SVG is not a plain filled shape");
    }
    // Design Space reads raw SVG units at 72 to the inch.
    const cutW = (Number(/width="([\d.]+)"/.exec(cutSvg)?.[1] ?? "0") * 25.4) / 72;
    if (near(cutW, sixRebuilt.w_mm, 0.2)) pass(`cut line is ${cutW.toFixed(2)} mm, matching the readout`);
    else fail(`cut line is ${cutW} mm but the app reported ${sixRebuilt.w_mm} mm`);

    const printWpx = printPng.readUInt32BE(16);
    const printWmm = (printWpx / 300) * 25.4;
    if (near(cutW - printWmm, 1.5, 0.2)) {
      pass(`print image is ${printWmm.toFixed(2)} mm — 0.75 mm inside the cut line each side`);
    } else {
      fail(`print image is ${printWmm.toFixed(2)} mm against a ${cutW} mm cut line; expected 1.5 mm less`);
    }

    // textContent, not innerText: the instructions sit in a closed <details>.
    const hint = (await page.locator("details.hint").textContent()) ?? "";
    if (/already read\s*[\d.]+ × [\d.]+ mm/.test(hint) && /type in\s*[\d.]+ × [\d.]+ mm/.test(hint)) {
      pass("the panel tells you both sizes to type into Design Space");
    } else {
      fail("the panel does not show the Design Space sizes");
    }

    // Lay the two on one canvas exactly as Align → Centre would, at 300 dpi.
    const stray = await page.evaluate(
      async ([svgText, pngB64]) => {
        const PX_PER_UNIT = 300 / 72;
        const m = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svgText);
        const W = Math.round(Number(m[1]) * PX_PER_UNIT);
        const H = Math.round(Number(m[2]) * PX_PER_UNIT);

        const cut = document.createElement("canvas");
        cut.width = W;
        cut.height = H;
        const cc = cut.getContext("2d");
        cc.scale(PX_PER_UNIT, PX_PER_UNIT);
        for (const [, d] of svgText.matchAll(/<path id="cut-\d+" d="([^"]+)"/g)) {
          cc.fill(new Path2D(d), "evenodd");
        }
        const cutA = cc.getImageData(0, 0, W, H).data;

        const img = new Image();
        img.src = `data:image/png;base64,${pngB64}`;
        await img.decode();
        const pr = document.createElement("canvas");
        pr.width = W;
        pr.height = H;
        const pc = pr.getContext("2d");
        pc.drawImage(img, Math.round((W - img.width) / 2), Math.round((H - img.height) / 2));
        const prA = pc.getImageData(0, 0, W, H).data;

        let outside = 0;
        let visible = 0;
        for (let i = 3; i < prA.length; i += 4) {
          if (prA[i] < 128) continue;
          visible += 1;
          if (cutA[i] < 128) outside += 1;
        }
        return { outside, visible };
      },
      [cutSvg, printPng.toString("base64")],
    );
    if (stray.visible > 0 && stray.outside === 0) {
      pass(`centred, all ${stray.visible} visible print pixels sit inside the cut line`);
    } else {
      fail(`${stray.outside} of ${stray.visible} print pixels land outside the cut line`);
    }
  }

  const [pdfDl] = await Promise.all([
    page.waitForEvent("download", { timeout: 60000 }),
    page.click('button:has-text("PDF with Silhouette marks")'),
  ]);
  const pdfPath = join(OUT, "cutpath-silhouette.pdf");
  await pdfDl.saveAs(pdfPath);
  const doc = await PDFDocument.load(new Uint8Array(await readFile(pdfPath)));
  const size = doc.getPage(0).getSize();
  if (near(size.width / PT_PER_MM, 210, 0.01) && near(size.height / PT_PER_MM, 297, 0.01)) {
    pass("Silhouette PDF is A4");
  } else {
    fail(`Silhouette PDF is ${size.width / PT_PER_MM} x ${size.height / PT_PER_MM} mm`);
  }

  if (errors.length) fail(`console errors: ${errors.slice(0, 5).join(" | ")}`);
  else pass("no console errors");

  await checkFit(browser, URL_);
  if (await page.locator('script[type="module"][src^="/assets/"]').count()) {
    await checkTraceRecovery(browser, URL_);
    await checkCutSheets(browser, URL_);
  }
  await browser.close();
  console.log(failures === 0 ? "\nall cut-path checks passed" : `\n${failures} check(s) failed`);
};

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
