import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, type PrintItem, type Project } from "../types";
import { cutGuide, savingSuggestion } from "./cutGuide";
import { JOURNAL_PAPERS, journalPaper, type PaperSize } from "./journalPaper";
import { fitSuggestion, packProject } from "./packProject";
import { buildPrintItems, printSignature } from "./printItems";

const photo = (w_mm: number, h_mm: number, copies = 1): PrintItem => ({
  id: "photo", w_mm, h_mm, copies, label: "P1", assetId: "asset", fromSpread: "page", fromSlot: "S1",
  shape: "rect", crop: { x: 0, y: 0, w: 1, h: 1 }, rotation: 0, straighten_deg: 0,
});

describe("Journal paper", () => {
  it("keeps existing A4 receipts valid and separates every smaller paper, even with identical placements", () => {
    const saved: Project = {
      name: "Test", id: "project", updatedAt: 0, formatId: "a5",
      settings: { ...DEFAULT_SETTINGS },
      spreads: [{ id: "page", templateId: "a5-4-grid", placements: [{
        slotId: "S1", assetId: "test", copies: 1, rotation: 0, straighten_deg: 0,
        crop: { x: 0, y: 0, w: 1, h: 1 },
      }] }],
    };
    delete saved.settings.paperSize;
    const items = buildPrintItems(saved);
    const old = printSignature(saved, items);
    expect(JSON.parse(old)).toEqual(["a5", ["a5-4-grid"], 0, 0, true, true, false, true, "square",
      [[0, "S1", "test", 1, "rect", 0, 0, 61.5, 92.5, 0, 0, 1, 1]]]);
    const signatures = JOURNAL_PAPERS.map(({ id }) => {
      saved.settings.paperSize = id;
      expect(buildPrintItems(saved)).toEqual(items);
      return printSignature(saved, items);
    });
    expect(signatures[0]).toBe(old);
    expect(new Set(signatures).size).toBe(4);
    expect(journalPaper("unknown").id).toBe("a4");
  });

  it.each([[54, 72], [72, 54]])("saves a 6 × 4 sheet with two %s × %s mm prints", (w, h) => {
    const items = [photo(w, h, 2)];
    const { result } = packProject(items, 3, 0.3, true, "6x4");
    expect(result.sheets).toBe(1);
    expect(result.unplaceable).toHaveLength(0);
    const steps = cutGuide(result, items, 0.3);
    expect(steps.map((s) => s.kind)).toEqual(["across", "separate", "finish"]);
    expect(steps[0].sheet.horizontals).toEqual([5, 77.6]);
    expect(steps[1].strip?.verticals).toEqual([5, 59.6, 62.6, 117.2]);
    expect(steps[1].strip?.prints.map((p) => p.rotated)).toEqual([w > h, w > h]);
  });

  it("calculates savings on the selected paper, without using A4 capacity", () => {
    const settings = { ...DEFAULT_SETTINGS, paperSize: "6x4" as const, allowRotate: false };
    const items = [photo(72, 54, 4)];
    const { result } = packProject(items, 0, 0, false, "6x4");
    expect(result.sheets).toBe(4);
    expect(savingSuggestion(result, items, settings)).toEqual({ saved: 2, patch: { allowRotate: true } });
    const fixed = packProject(items, 3, 0, true, "6x4").result;
    expect(fixed.sheets).toBe(2);
    expect(savingSuggestion(fixed, items, { ...settings, allowRotate: true, gap_mm: 3 })).toBeNull();
  });

  it("only offers a different size when all the prints including bleed fit", () => {
    const repair = (paperSize: PaperSize, w: number, h: number) =>
      fitSuggestion([photo(w, h)], { ...DEFAULT_SETTINGS, paperSize, bleed_mm: 0.3 })?.patch;
    expect(repair("6x4", 94, 94)).toEqual({ paperSize: "7x5" });
    expect(repair("6x4", 167.8, 95)).toEqual({ paperSize: "a5" });
    expect(repair("7x5", 138, 175)).toEqual({ paperSize: "a4" });
    expect(repair("a5", 240, 255)).toBeUndefined();
  });
});
