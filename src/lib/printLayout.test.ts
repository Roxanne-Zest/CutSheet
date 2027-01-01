import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, type PrintItem, type Project } from "../types";
import { cutGuide } from "./cutGuide";
import { generatePdf, packProject } from "./pdf";
import { inspectPdf, tinyJpegBytes } from "./pdfInspect";
import { buildPrintItems } from "./printItems";
import { ptToMm } from "./units";

const placement = {
  assetId: "asset", crop: { x: 0, y: 0, w: 1, h: 1 },
  rotation: 0 as const, straighten_deg: 0, copies: 1 as const,
};

function project(formatId: string): Project {
  return {
    name: "Holiday", id: "journal", formatId, updatedAt: 0,
    settings: { ...DEFAULT_SETTINGS, paperSize: "a5" },
    spreads: [{
      id: "page", templateId: formatId + "__hero-bottom-3",
      placements: ["S1", "S2", "S3", "S4"].map((slotId) => ({ ...placement, slotId })),
    }],
  };
}

describe("Rotate to fit", () => {
  it.each(["a5", "hobonichi-cousin"])("keeps all four %s prints on one A5 sheet", (format) => {
    const items = buildPrintItems(project(format));
    expect(items).toHaveLength(4);
    for (const gap of [0, 3]) {
      const { result } = packProject(items, gap, 0, true, "a5");
      expect(result.sheets).toBe(1);
      expect(result.placements).toHaveLength(4);
      expect(result).toEqual(packProject(items, gap, 0, false, "a5").result);
      expect(cutGuide(result, items, 0)[0].sheet.strips.map((s) => s.prints.length)).toEqual([1, 3]);
    }
  });

  it("rejects a shorter layout if it omits prints that need to turn", () => {
    const items = [{ ...buildPrintItems(project("a5"))[0], w_mm: 54, h_mm: 120, copies: 4 }];
    const off = packProject(items, 0, 0, false, "6x4").result;
    expect(off.unplaceable).toHaveLength(4);
    const on = packProject(items, 0, 0, true, "6x4").result;
    expect(on.placements).toHaveLength(4);
    expect(on.placements.every((p) => p.rotated)).toBe(true);
    expect(on.unplaceable).toHaveLength(0);
  });
});

describe("numbers on 5 mm frames", () => {
  it.each([0, 3] as const)("keeps all four copy numbers inside their own column at %s mm gap", async (gap_mm) => {
    const journal = project("a5");
    journal.settings = { ...journal.settings, gap_mm, allowRotate: false, idLabels: true };
    const item: PrintItem = {
      ...buildPrintItems(journal)[0], w_mm: 5, h_mm: 94, copies: 4, label: "P12",
    };
    const pdf = await generatePdf({
      project: journal, items: [item],
      sources: new Map([["asset", { bitmap: {} as CanvasImageSource, w_px: 800, h_px: 1600 }]]),
      rasterize: async () => ({ bytes: tinyJpegBytes(), widthPx: 1, heightPx: 1, dpi: 300 }),
    });
    const [sheet] = await inspectPdf(pdf.bytes);
    expect(sheet.images).toHaveLength(4);
    // Read the font and direction directly from the exported text matrices.
    const ids = [...sheet.raw.matchAll(/(\S+) Tf\s+\S+ TL\s+(.+) Tm\s+<5031322E3([1-4])> Tj/g)];
    expect(ids).toHaveLength(4);
    for (const [, fontSize, matrix, copy] of ids) {
      const [dx, dy, , , x, y] = matrix.split(" ").map(Number);
      const left = 5 + (Number(copy) - 1) * (5 + gap_mm);
      const baseline = sheet.h_mm - ptToMm(y);
      // P12.1 through P12.4 are all 2.613 em in Helvetica.
      const width = ptToMm(2.613 * Number(fontSize));
      expect(ptToMm(x)).toBeGreaterThan(left);
      expect(ptToMm(x) + dx * width + Math.abs(dy) * ptToMm(Number(fontSize))).toBeLessThan(left + 5);
      if (gap_mm) {
        expect(dy).toBe(0);
        expect(baseline).toBeLessThan(5);
      } else {
        expect(dy).toBe(-1);
        expect(baseline).toBeGreaterThan(5);
        expect(baseline + width).toBeLessThan(99);
      }
    }
    // A white chip crossing a cut would still obscure its neighbour.
    const chips = [...sheet.raw.matchAll(/1 0 0 1 (\S+) \S+ cm\n(?:1 0 0 1 0 0 cm\n){2}0 0 m\n0 \S+ l\n(\S+) \S+ l/g)];
    expect(chips).toHaveLength(gap_mm ? 0 : 4);
    chips.forEach(([, origin, width], i) => {
      expect(ptToMm(Number(origin))).toBeGreaterThan(5 + i * 5);
      expect(ptToMm(Number(origin) + Number(width))).toBeLessThan(10 + i * 5);
    });
  });
});
