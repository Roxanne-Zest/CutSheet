import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../types";
import type { PrintItem, Project } from "../types";
import { generatePdf } from "./pdf";
import { inspectPdf, tinyJpegBytes } from "./pdfInspect";
import { ptToMm } from "./units";

// Independent dimensions for reading the exported PDF back, in millimetres.
const papers = [
  { id: "6x4", label: "6 × 4 in", width: 152.4, height: 101.6 },
  { id: "7x5", label: "7 × 5 in", width: 177.8, height: 127 },
  { id: "a5", label: "A5", width: 148, height: 210 },
] as const;

const photo: PrintItem = {
  id: "image", assetId: "photo", label: "P1", copies: 1,
  fromSpread: "spread", fromSlot: "s1", shape: "rect", rotation: 0,
  straighten_deg: 0, crop: { x: 0, y: 0, w: 1, h: 1 }, w_mm: 54, h_mm: 120,
};

function fixture(paperSize: typeof papers[number]["id"]) {
  const project: Project = {
    id: "project", name: "A long holiday name 🍋 ".repeat(25), updatedAt: 0, formatId: "a5",
    settings: { ...DEFAULT_SETTINGS, paperSize },
    spreads: [{ id: "spread", templateId: "a5-4-grid", placements: [] }],
  };
  const sources = new Map([["photo", { bitmap: {} as CanvasImageSource, w_px: 1800, h_px: 4000 }]]);
  const rasterize = vi.fn(async () => ({ bytes: tinyJpegBytes(), widthPx: 1, heightPx: 1, dpi: 300 }));
  return { project, sources, rasterize };
}

describe.each(papers)("Journal PDF on $label paper", ({ id, label, width, height }) => {
  it("prints only the selected sheet size, with all copies, exact rotation and a ruler on every sheet", async () => {
    const opts = fixture(id);
    const result = await generatePdf({ ...opts, items: [{ ...photo, copies: 4 }] });
    const pages = await inspectPdf(result.bytes);
    expect(result.planSheets).toBe(0);
    expect(pages).toHaveLength(result.sheets);
    expect(pages.length).toBeGreaterThan(1);
    expect(opts.rasterize).toHaveBeenCalledTimes(1);
    expect((await PDFDocument.load(result.bytes)).getTitle()).toContain(opts.project.name);
    expect(pages.flatMap((page) => page.images)).toHaveLength(4);

    for (const [i, page] of pages.entries()) {
      expect(page.w_mm).toBeCloseTo(width, 9);
      expect(page.h_mm).toBeCloseTo(height, 9);
      for (const image of page.images) {
        expect(image.w_mm).toBeCloseTo(54, 9);
        expect(image.h_mm).toBeCloseTo(120, 9);
        expect(image.rotation_deg).toBeCloseTo(90, 9);
      }
      const rule = page.lines.filter((l) => Math.abs(l.length_mm - 100) < 1e-9);
      expect(rule).toHaveLength(1);
      expect(rule[0].x1_mm).toBeCloseTo(7, 9);
      expect(rule[0].x2_mm).toBeCloseTo(107, 9);
      expect(rule[0].y1_mm).toBeCloseTo(height - 12, 9);
      expect(rule[0].y2_mm).toBeCloseTo(height - 12, 9);
      expect(page.texts).toContain(label);
      expect(page.texts).toContain(`Sheet ${i + 1} of ${pages.length}`);
      expect(page.texts.join(" ")).toMatch(/100%.*100 mm/);
      expect(page.texts.join(" ")).not.toMatch(/holiday|Layout plan/);
    }
  });

  it("keeps crop marks and the compact footer clear of a full printable area", async () => {
    const items = [{ ...photo, w_mm: width - 10, h_mm: height - 21 }];
    const { bytes } = await generatePdf({ ...fixture(id), items });
    const [page] = await inspectPdf(bytes);
    const ticks = page.lines.filter((l) => Math.abs(l.length_mm - 3.2) < 1e-9);
    expect(ticks).toHaveLength(4);
    for (const [i, y] of [5, height - 16].entries()) {
      const left = ticks[2 * i];
      const right = ticks[2 * i + 1];
      expect(left.x1_mm).toBeCloseTo(1, 9);
      expect(right.x2_mm).toBeCloseTo(width - 1, 9);
      expect(left.y1_mm).toBeCloseTo(y, 9);
      expect(right.y1_mm).toBeCloseTo(y, 9);
    }
    // Baselines are measured from the bottom in the raw PDF. The right
    // column starts beyond the ruler and its "mm" label, even on A5.
    const labels = [...page.raw.matchAll(/1 0 0 1 (\S+) (\S+) Tm\s+<([\da-f]+)> Tj/gi)];
    expect(labels).toHaveLength(page.texts.length);
    for (const [, x, y, hex] of labels) {
      expect(ptToMm(Number(y))).toBeGreaterThanOrEqual(5);
      expect(ptToMm(Number(y))).toBeLessThan(14);
      const text = Buffer.from(hex, "hex").toString("latin1");
      if (text === label || text.startsWith("Sheet ")) {
        expect(ptToMm(Number(x))).toBeGreaterThan(114);
        expect(ptToMm(Number(x))).toBeLessThan(width - 5);
      }
    }
  });

  it("refuses partial or blank exports, including when bleed pushes one print over the edge", async () => {
    const opts = fixture(id);
    opts.project.settings.bleed_mm = 0.3;
    const tooBig = { ...photo, id: "other", w_mm: width - 10, h_mm: height - 21 };
    await expect(generatePdf({ ...opts, items: [photo, tooBig] })).rejects.toThrow(label);
    await expect(generatePdf({ ...opts, items: [] })).rejects.toThrow(label);
    opts.sources.clear();
    await expect(generatePdf({ ...opts, items: [photo] })).rejects.toThrow("Missing photo");
    expect(opts.rasterize).not.toHaveBeenCalled();
  });
});
