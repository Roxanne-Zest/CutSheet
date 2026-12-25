import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../types";
import type { OutputSettings, PrintItem, Project } from "../types";
import { cutGuide, savingSuggestion } from "./cutGuide";
import { generatePdf, packProject } from "./pdf";
import { inspectPdf, tinyJpegBytes } from "./pdfInspect";
import { round } from "./units";

const photo = (id: string, w_mm: number, h_mm: number, copies = 1): PrintItem => ({
  id, w_mm, h_mm, copies, label: id,
  assetId: "asset", fromSpread: "spread", fromSlot: id, shape: "rect",
  crop: { x: 0, y: 0, w: 1, h: 1 }, rotation: 0, straighten_deg: 0,
});

const sample = [photo("square", 94, 94, 2), photo("wide", 94, 45, 4), photo("tall", 45, 61.3, 6)];

describe("cut guide", () => {
  it("uses each copy exactly once, with one line per shared edge and the packed rotation", () => {
    const { result } = packProject(sample, 0, 0, true);
    const steps = cutGuide(result, sample, 0);
    expect(steps.map((s) => s.kind)).toEqual(["across", ...Array(5).fill("separate")]);
    const { strips, horizontals } = steps[0].sheet;
    expect(horizontals).toEqual([5, 99, 144, 189, 234, 279]);
    expect(strips[0].verticals).toEqual([5, 99, 193]);
    expect(strips[3].verticals).toEqual([5, 66.3, 127.6, 188.9]);
    expect(strips[3].prints[0]).toMatchObject({ label: "tall.1", w: 61.3, h: 45, rotated: true });
    const labels = strips.flatMap((s) => s.prints.map((p) => p.label));
    expect(labels).toHaveLength(12);
    expect(new Set(labels).size).toBe(12);
  });

  it("finishes shorter prints after separating a strip, and follows curved outlines", () => {
    const items = [
      photo("big", 120, 74), photo("short", 70, 50),
      { ...photo("curved", 100, 40), shape: "arch" as const },
    ];
    const { result } = packProject(items, 3, 0, false);
    const steps = cutGuide(result, items, 0);
    expect(steps.map((s) => s.kind)).toEqual(["across", "separate", "finish", "separate", "finish"]);
    expect(steps[0].sheet.horizontals).toEqual([5, 79, 82, 122]);
    expect(steps[2].strip?.verticals).toEqual([5, 125, 128, 198]);
  });

  it.each([0, 0.3])("matches crop marks read back from each PDF sheet with %s mm bleed", async (bleed) => {
    const settings = { ...DEFAULT_SETTINGS, gap_mm: 3 as const, bleed_mm: bleed };
    const project: Project = {
      id: "test", name: "Test", spreads: [], updatedAt: 0, formatId: "a5", settings,
    };
    const pdf = await generatePdf({
      project, items: sample,
      sources: new Map([["asset", { bitmap: {} as CanvasImageSource, w_px: 1000, h_px: 1000 }]]),
      rasterize: async () => ({ bytes: tinyJpegBytes(), widthPx: 1, heightPx: 1, dpi: 300 }),
    });
    const pages = (await inspectPdf(pdf.bytes)).slice(-pdf.sheets);
    const steps = cutGuide(pdf.packResult, sample, bleed);
    const sheets = steps.filter((s) => s.kind === "across").map((s) => s.sheet);
    expect(sheets.map((s) => s.number)).toEqual([1, 2]);
    if (bleed) expect(steps.filter((s) => s.kind === "finish")).toHaveLength(
      sheets.flatMap((s) => s.strips).length,
    );
    for (const sheet of sheets) {
      const { lines } = pages[sheet.number - 1];
      const across = lines.filter((l) => round(l.x1_mm, 2) === 1 && round(l.x2_mm, 2) === 4.2);
      expect(across.map((l) => round(l.y1_mm, 2))).toEqual(sheet.horizontals);
      for (const strip of sheet.strips) {
        const ticks = lines.filter((l) => round(l.y1_mm, 2) === round(strip.top, 2)
          && round(l.length_mm, 2) === 1.6);
        expect(ticks.map((l) => round(l.x1_mm, 2))).toEqual(strip.verticals);
      }
    }
  });

  it("does not invent cuts when there is nothing to print", () => {
    const items = [photo("impossible", 400, 400)];
    expect(cutGuide(packProject(items, 0, 0, true).result, items, 0)).toEqual([]);
  });
});

describe("paper savings", () => {
  const suggestion = (settings: OutputSettings, items = sample) => {
    const { gap_mm, bleed_mm, allowRotate } = settings;
    const { result } = packProject(items, gap_mm, bleed_mm, allowRotate);
    return savingSuggestion(result, items, settings);
  };
  it("only suggests changes that save whole sheets, preserving a gap where possible", () => {
    expect(suggestion(DEFAULT_SETTINGS)).toBeNull();
    expect(suggestion({ ...DEFAULT_SETTINGS, allowRotate: false })).toEqual({
      saved: 1, patch: { allowRotate: true },
    });
    expect(suggestion({ ...DEFAULT_SETTINGS, gap_mm: 3 })).toEqual({
      saved: 1, patch: { allowRotate: true, gap_mm: 0, bleed_mm: 0 },
    });
    expect(suggestion({ ...DEFAULT_SETTINGS, gap_mm: 3 }, [...sample, photo("large", 400, 400)])).toBeNull();
  });
});
