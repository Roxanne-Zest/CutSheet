import { describe, expect, it } from "vitest";
import { buildMask } from "./mask";
import { cleanMask } from "./clean";
import { measurePaintedBorder, measureBorderPx } from "./sheet";
import { MAX_BORDER_VARIATION } from "./pipeline";
import { dilate } from "./edt";
import { DEFAULT_CUTPATH, newMask } from "./types";
import type { Rgba } from "./mask";

/**
 * Stickers built to order: a dark artwork shape, a painted border round it,
 * and a dial for how evenly that border was painted.
 */
const SIZE = 600;

const ART = [40, 60, 90] as const;
const PAINT = [247, 246, 244] as const;
const PAPER = [255, 255, 255] as const;

/** A disc with a ring round it; `wobbleFrac` ripples the ring's outer edge. */
const disc = (wobbleFrac: number, lobes = 7): Rgba => {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  const mid = SIZE / 2;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const o = (y * SIZE + x) * 4;
      const ang = Math.atan2(y - mid, x - mid);
      const d = Math.hypot(x - mid, y - mid);
      const art = SIZE * 0.28;
      const edge = art + SIZE * 0.09 + wobbleFrac * SIZE * Math.sin(ang * lobes);
      const v = d <= art ? ART : d <= edge ? PAINT : PAPER;
      data[o] = v[0]; data[o + 1] = v[1]; data[o + 2] = v[2]; data[o + 3] = 255;
    }
  }
  return { data, w: SIZE, h: SIZE };
};

/**
 * A shape with a genuinely even border: the artwork dilated by a fixed radius,
 * which is what an even border means. Adding a constant to a radius is not
 * that — across the flank of a star's lobe it leaves a much thinner band — so
 * it would test the fixture rather than the measurement.
 */
const evenBordered = (inside: (x: number, y: number) => boolean, borderPx: number): Rgba => {
  const mask = newMask(SIZE, SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) if (inside(x, y)) mask.data[y * SIZE + x] = 1;
  }
  const grown = dilate(mask, borderPx);
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE * SIZE; i++) {
    const v = mask.data[i] ? ART : grown.data[i] ? PAINT : PAPER;
    data[i * 4] = v[0]; data[i * 4 + 1] = v[1]; data[i * 4 + 2] = v[2]; data[i * 4 + 3] = 255;
  }
  return { data, w: SIZE, h: SIZE };
};

const starShape = (x: number, y: number): boolean => {
  const mid = SIZE / 2;
  const a = Math.atan2(y - mid, x - mid);
  return Math.hypot(x - mid, y - mid) <= SIZE * (0.17 + 0.11 * Math.cos(a * 5));
};

const discShape = (x: number, y: number): boolean =>
  Math.hypot(x - SIZE / 2, y - SIZE / 2) <= SIZE * 0.28;

const measure = (img: Rgba) => {
  const s = DEFAULT_CUTPATH;
  const outline = cleanMask(
    buildMask(img, { ...s, target: "sticker", backgroundTolerance: 0.03 }).mask,
    { ...s, target: "sticker" },
  );
  const art = cleanMask(
    buildMask(img, { ...s, target: "artwork", backgroundTolerance: 0.12 }).mask,
    { ...s, target: "artwork" },
  );
  return measurePaintedBorder(outline.mask, art.mask, img);
};

describe("how evenly a border was painted", () => {
  it("reads an even border as even, whatever shape it is round", () => {
    // The numbers the threshold was chosen from. A dilated border is even by
    // construction, so these are the floor for any shape.
    expect(measure(evenBordered(discShape, 30)).variation).toBeCloseTo(0.03, 1);
    expect(measure(evenBordered(starShape, 30)).variation).toBeCloseTo(0.03, 1);
    expect(measure(evenBordered(starShape, 16)).variation).toBeCloseTo(0.05, 1);
    for (const img of [
      evenBordered(discShape, 30),
      evenBordered(starShape, 30),
      evenBordered(starShape, 16),
      disc(0),
    ]) {
      expect(measure(img).variation).toBeLessThan(MAX_BORDER_VARIATION);
    }
  });

  it("climbs steadily with the wobble, and is past the threshold where it shows", () => {
    const at = (amp: number) => measure(disc(amp)).variation;
    expect(at(0)).toBeLessThan(0.05);
    expect(at(0.005)).toBeCloseTo(0.1, 1);
    expect(at(0.01)).toBeCloseTo(0.21, 1);
    expect(at(0.02)).toBeCloseTo(0.41, 1);
    expect(at(0.035)).toBeCloseTo(0.72, 1);
    // Monotone, so the dial means something.
    expect(at(0.01)).toBeGreaterThan(at(0.005));
    expect(at(0.035)).toBeGreaterThan(at(0.02));
    // The wobble this tool exists for is well past the threshold.
    expect(at(0.035)).toBeGreaterThan(MAX_BORDER_VARIATION);
  });

  it("measures the amount of wobble, not how often it happens", () => {
    // Three lobes or fourteen, the same amplitude is the same problem for a
    // blade. A frequency measure would have called one of these smooth.
    const amp = 0.035;
    const three = measure(disc(amp, 3)).variation;
    const seven = measure(disc(amp, 7)).variation;
    const fourteen = measure(disc(amp, 14)).variation;
    expect(three).toBeCloseTo(seven, 1);
    expect(fourteen).toBeCloseTo(seven, 1);
  });

  it("still reports the border's width, which is what the old caller wanted", () => {
    const even = measure(evenBordered(discShape, 30));
    expect(even.width_px).toBeCloseTo(30, -0.5);
    const img = disc(0);
    expect(measureBorderPx(
      cleanMask(buildMask(img, { ...DEFAULT_CUTPATH, target: "sticker", backgroundTolerance: 0.03 }).mask, { ...DEFAULT_CUTPATH, target: "sticker" }).mask,
      cleanMask(buildMask(img, { ...DEFAULT_CUTPATH, target: "artwork", backgroundTolerance: 0.12 }).mask, { ...DEFAULT_CUTPATH, target: "artwork" }).mask,
      img,
    )).toBeCloseTo(measure(img).width_px, 6);
  });
});
