import { describe, expect, it } from "vitest";
import { FORMATS, templateById } from "../data/templates";
import type { Placement, Spread } from "../types";
import { placementsInReadingOrder } from "./autoLayout";
import { refitCrop } from "./frames";
import { cropCornersPx, fillCrop, panBy, setZoom, zoomOf } from "./geometry";

describe("manual journal edits", () => {
  it("keeps a straightened, panned photo at the chosen zoom through changes of frame and format", () => {
    const ctx = { iw: 1400, ih: 2100, straighten_deg: 9, aspect: 1 };
    const original = panBy(setZoom(fillCrop(ctx), ctx, 2), ctx, 0.1, -0.05);
    let crop = original;
    for (const { id } of FORMATS) {
      const slots = ["framed-80", "washi-7", "hero-bottom"].map((key) =>
        templateById(`${id}__${key}`)!.slots[0]);
      for (const slot of [...slots, { w_mm: 5, h_mm: 94 }]) {
        const next = { ...ctx, aspect: slot.w_mm / slot.h_mm };
        crop = refitCrop(crop, next);
        expect(zoomOf(crop, next)).toBeCloseTo(2, 9);
        expect(crop.x + crop.w / 2).toBeCloseTo(0.6, 9);
        expect(crop.y + crop.h / 2).toBeCloseTo(0.45, 9);
        expect((crop.w * ctx.iw) / (crop.h * ctx.ih)).toBeCloseTo(next.aspect, 9);
        for (const { x, y } of cropCornersPx(crop, next)) {
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(ctx.iw);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThanOrEqual(ctx.ih);
        }
      }
    }
  });

  it("reads both bottom-hero variants across then down, preserving gaps, repeats and copies", () => {
    const photo = (n: number, copies: Placement["copies"]): Placement => ({
      assetId: "same-source", slotId: "S" + n, rotation: 0, straighten_deg: 0, copies,
      crop: { x: 0, y: 0, w: 1, h: 1 },
    });
    for (const { id } of FORMATS) {
      const pages: Spread[] = [
        { id: "a", templateId: id + "__hero-bottom-2", placements: [photo(1, 3), photo(3, 2), photo(2, 1)] },
        { id: "b", templateId: id + "__hero-bottom-3", placements: [photo(4, 1), photo(1, 2), photo(2, 4)] },
      ];
      expect(placementsInReadingOrder(pages).map((p) => p.copies)).toEqual([1, 2, 3, 4, 1, 2]);
      expect(pages[0].placements[0].slotId).toBe("S1");
    }
  });
});
