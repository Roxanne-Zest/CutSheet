import { describe, expect, it } from "vitest";
import { inspectPdf } from "../pdfInspect";
import { toPdf } from "./exportPath";
import { pdfFitError } from "./pdfFit";

const rectangle = (w: number, h: number, marks: boolean) => ({
  name: "Rectangle", w_mm: w, h_mm: h, registrationMarks: marks,
  polys: [{
    outer: [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }],
    holes: [],
  }],
});

describe("A4 cut path PDF fit", () => {
  it.each([
    { marks: false, w: 186, h: 255, left: 12, top: 12 },
    { marks: true, w: 180, h: 219, left: 15, top: 39 },
  ])("keeps the largest safe cut true to size with marks=$marks", async ({ marks, w, h, left, top }) => {
    const [page] = await inspectPdf(await toPdf(rectangle(w, h, marks)));
    // The PDF's SVG transform uses a top-left origin. The raw path's
    // horizontal and vertical segments must start at the expected inset.
    const line = page.lines.find((l) => Math.abs(l.length_mm - w) < 0.001);
    expect(line?.x1_mm).toBeCloseTo(left, 3);
    expect(page.h_mm - line!.y1_mm).toBeCloseTo(top, 3);
    expect(page.lines.some((l) => Math.abs(l.length_mm - h) < 0.001)).toBe(true);
    expect(page.lines.some((l) => Math.abs(l.length_mm - 100) < 1e-8)).toBe(true);
  });

  it.each([
    { marks: false, w: 186.01, h: 10 },
    { marks: false, w: 10, h: 255.01 },
    { marks: false, w: 214.1, h: 214.1 },
    { marks: true, w: 180.01, h: 10 },
    { marks: true, w: 10, h: 219.01 },
  ])("rejects $w × $h mm with marks=$marks before decoding the image", async ({ marks, w, h }) => {
    const limit = marks ? "180 × 219 mm" : "186 × 255 mm";
    expect(pdfFitError(w, h, marks)).toContain(limit);
    const artworkPng = new Uint8Array([0]);
    await expect(toPdf({ ...rectangle(w, h, marks), artworkPng })).rejects.toThrow(limit);
  });
});
