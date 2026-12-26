import { describe, expect, it } from "vitest";
import { medianFilter3, type Rgba } from "./mask";
import { runCutPath } from "./pipeline";
import { DEFAULT_CUTPATH } from "./types";

const auto = { ...DEFAULT_CUTPATH, target: "auto" as const };

// All RGB bytes are identical. Only the alpha channel describes the stickers.
const discs = (size: number, radii: number[]): Rgba => {
  const data = new Uint8ClampedArray(size * size * 4);
  radii.forEach((r, i) => {
    const cx = size * (i % 2 ? 0.75 : 0.25);
    const cy = size * (i < 2 ? 0.25 : 0.75);
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) data[(y * size + x) * 4 + 3] = 255;
      }
    }
  });
  return { w: size, h: size, data };
};

describe("sheet detection before cutting", () => {
  it("invalidates both image caches even when the same pixel buffer is reused", () => {
    const source = discs(192, [30]);
    const filtered = medianFilter3(source);
    expect(medianFilter3({ ...source, data: source.data.slice() })).toBe(filtered);
    expect(runCutPath(source, auto).polys).toHaveLength(1);
    source.data.set(discs(192, [30, 30, 30, 30]).data);
    expect(medianFilter3(source)).not.toBe(filtered);
    expect(runCutPath(source, auto).polys).toHaveLength(4);
  });

  it("counts all stickers even if blade clearance removes the small ones", () => {
    const source = discs(400, [40, 7, 7, 7]);
    const small = runCutPath(source, auto);
    expect(small.stats).toMatchObject({ detectedStickers: 4, missingStickers: 3, stickers: 1 });
    const sheet = runCutPath(source, { ...auto, width_mm: 180 });
    expect(sheet.stats).toMatchObject({ detectedStickers: 4, missingStickers: 0, stickers: 4 });
  });

  it("excludes tiny debris from the sheet count", () => {
    const single = runCutPath(discs(400, [60, 3, 4, 5]), auto);
    expect(single.stats).toMatchObject({ detectedStickers: 1, missingStickers: 0, stickers: 1 });
  });
});
