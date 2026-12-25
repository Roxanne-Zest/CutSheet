import { describe, expect, it } from "vitest";
import { templatesForFormat } from "../data/templates";
import { cropCornersPx, fillCrop, setZoom, zoomOf } from "./geometry";
import { arrangeTrip, aspectMismatch, dpiIn, DEFAULT_ARRANGE, type ArrangeOptions, type TripPhoto } from "./autoLayout";

const templates = templatesForFormat("a5");
const photos: TripPhoto[] = ["b", "a", "c"].map((id, i) => ({
  id,
  name: id + ".jpg",
  w_px: 2100,
  h_px: 1400,
  takenAt: new Date(2026, 1, 25, 12, 0, i).getTime(),
  thumb: "4f".repeat(64),
  contrast: 50,
  sharpness: i + 1,
}));
const existing = [
  { assetId: "a", copies: 2 },
  { assetId: "b", copies: 4 },
  { assetId: "a", copies: 3 },
];
const plan = (options: Partial<ArrangeOptions>) => arrangeTrip(photos, templates, {
  ...DEFAULT_ARRANGE, existing, maxPerSpread: 1, ...options,
});

const requests = (options: Partial<ArrangeOptions>) => plan(options).spreads
  .flatMap((s) => s.placements.map((p) => [p.assetId, p.copies]));

describe("rearranging a journal with print requests", () => {
  it("carries the copy count of each placement, even for a repeated source", () => {
    expect(requests({ order: "keep" })).toEqual([["a", 2], ["b", 4], ["a", 3], ["c", 1]]);
    expect(requests({ order: "reverse" })).toEqual([["c", 1], ["a", 3], ["b", 4], ["a", 2]]);
    expect(requests({ order: "name" })).toEqual([["a", 2], ["a", 3], ["b", 4], ["c", 1]]);
    expect(requests({ order: "time", skipDuplicates: false })).toEqual([
      ["b", 4], ["a", 2], ["a", 3], ["c", 1],
    ]);
    expect(existing.map((p) => p.copies)).toEqual([2, 4, 3]);
  });

  it("keeps every deliberate placement within a burst, even if a new shot is sharper", () => {
    expect(requests({})).toEqual([["b", 4], ["a", 2], ["a", 3]]);
    expect(plan({}).skipped.map((p) => p.id)).toEqual(["c"]);
    expect(plan({}).bursts).toBe(1);
    const placed = [...existing, { assetId: "c", copies: 1 }];
    expect(plan({ existing: placed }).bursts).toBe(0);
    expect(plan({ existing: placed }).skipped).toHaveLength(0);
  });

  it("still picks the sharpest unplaced frame on a fresh import", () => {
    expect(requests({ existing: [] })).toEqual([["c", 1]]);
    expect(plan({ existing: [] }).skipped).toHaveLength(2);
  });

  it("does not bring another journal's photos into a selected subset", () => {
    const subset = arrangeTrip(photos.slice(2), templates, { ...DEFAULT_ARRANGE, order: "keep", existing });
    expect(subset.spreads.flatMap((s) => s.photoIds)).toEqual(["c"]);
  });
});

describe("rearranging edited placements", () => {
  const portrait = { ...templates[0].slots[0], w_mm: 40, h_mm: 60 };
  const ctx = { iw: 1400, ih: 2100, aspect: 40 / 60, straighten_deg: 6.5 };
  const crop = setZoom(fillCrop(ctx), ctx, 2);
  const original = { assetId: "a", copies: 4, rotation: 90, straighten_deg: 6.5, shape: "arch", crop } as const;
  const again = { ...original, rotation: 270, copies: 2, shape: "circle", straighten_deg: -6.5 } as const;
  const arrangeInto = (slot: typeof portrait) => arrangeTrip(
    [photos[1]], [{ ...templates[0], slots: [slot] }],
    { ...DEFAULT_ARRANGE, order: "reverse", existing: [original, again] },
  ).spreads.flatMap((s) => s.placements);

  it("keeps distinct edits, copies and exact crops when the same photo is used twice", () => {
    expect(arrangeInto(portrait)).toEqual([
      { ...again, slotId: portrait.id },
      { ...original, slotId: portrait.id },
    ]);
  });

  it("adapts zoom and scores the edited image in its rotated orientation", () => {
    const wide = { ...portrait, w_mm: 80 };
    const changed = arrangeInto(wide)[1].crop;
    const next = { ...ctx, aspect: 80 / 60 };
    expect(zoomOf(changed, next)).toBeCloseTo(2);
    expect(changed.w * next.iw / (changed.h * next.ih)).toBeCloseTo(next.aspect);
    for (const { x, y } of cropCornersPx(changed, next)) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(next.iw);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(next.ih);
    }
    const edited = { ...photos[1], ...original };
    expect(aspectMismatch(portrait, edited)).toBe(0);
    expect(dpiIn(wide, edited)).toBeCloseTo(changed.w * next.iw * 25.4 / wide.w_mm);
  });
});
