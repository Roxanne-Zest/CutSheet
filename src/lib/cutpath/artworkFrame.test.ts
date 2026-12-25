import { describe, expect, it } from "vitest";
import { exportFrame, previewFrame } from "./artworkFrame";

describe("painting a sticker outside the original image", () => {
  const full = { w: 800, h: 600 };
  const edge = { x: -2, y: 4, w: 14, h: 13 };
  it("moves the source and masks together for a left and bottom overhang", () => {
    expect(exportFrame(full, 20, edge)).toEqual({ w: 560, h: 520, pxPerMm: 40, ox: 80, oy: -160 });
  });
  it("keeps a full border and the original image inside a bounded preview", () => {
    const { w, h, pxPerMm, ox, oy } = previewFrame(full, 20, edge);
    expect(w).toBeLessThanOrEqual(800);
    expect(h).toBeLessThanOrEqual(600);
    expect(ox - 2 * pxPerMm).toBeGreaterThan(0);
    expect(oy + 17 * pxPerMm).toBeLessThan(h);
    expect(ox + 20 * pxPerMm).toBeLessThanOrEqual(w + 0.5);
    expect(oy).toBeGreaterThanOrEqual(0);
  });
  it("uses 300 dpi on a low-resolution source and sizes an inset separately", () => {
    const inset = { x: -1.25, y: 4.75, w: 12.5, h: 11.5 };
    const frame = exportFrame({ w: 40, h: 30 }, 20, inset);
    expect(frame.pxPerMm).toBeCloseTo(300 / 25.4);
    expect(frame.w).toBe(Math.round(12.5 * 300 / 25.4));
    expect(frame.h).toBe(Math.round(11.5 * 300 / 25.4));
    expect(frame.ox).toBeCloseTo(1.25 * 300 / 25.4);
  });
  it("preserves large photos at native size and rejects excessive canvas allocations", () => {
    const big = { w: 8000, h: 6000 };
    const cut = { x: 0, y: 0, w: 40, h: 30 };
    expect(exportFrame(big, 40, cut)).toMatchObject(big);
    const hugeBorder = { x: -5, y: -5, w: 11, h: 10.75 };
    expect(() => exportFrame({ w: 1200, h: 900 }, 1, hugeBorder)).toThrow(/reduce the border/);
    expect(() => exportFrame(full, 40, { ...cut, w: 2000, h: 1 })).toThrow(/too large/);
  });
});
