import { describe, expect, it } from "vitest";
import { remapTemplate } from "../lib/layoutChange";
import { FORMATS, TEMPLATES, templateById } from "./templates";

const variants = ["framed-80", "hero-bottom", "hero-bottom-2", "hero-bottom-3", "washi-7", "washi-12", "stickers"];

describe.each(FORMATS)("optional layouts for $name", (format) => {
  const { id, page_w_mm: width, page_h_mm: height, margin_mm: margin } = format;
  const layout = (key: string) => templateById(`${id}__${key}`)!;

  it("keeps every photo and decoration separate and within the page margins", () => {
    for (const key of variants) {
      const t = layout(key);
      expect(t.manualOnly, key).toBe(true);
      const boxes = [...t.slots, ...(t.guides ?? [])];
      for (const [i, box] of boxes.entries()) {
        const { x_mm: x, y_mm: y, w_mm: w, h_mm: h } = box;
        expect(Math.min(w, h), key).toBeGreaterThan(0);
        expect(Math.min(x, y, width - x - w, height - y - h), key).toBeGreaterThanOrEqual(margin - 1e-8);
        for (const other of boxes.slice(i + 1)) {
          expect(
            x + w <= other.x_mm || other.x_mm + other.w_mm <= x ||
            y + h <= other.y_mm || other.y_mm + other.h_mm <= y, key,
          ).toBe(true);
        }
      }
    }
  });

  it("centres a photo at 80% of both full page dimensions", () => {
    const [photo] = layout("framed-80").slots;
    expect(photo.w_mm).toBeCloseTo(width * 0.8, 5);
    expect(photo.h_mm).toBeCloseTo(height * 0.8, 5);
    expect(photo.x_mm).toBeCloseTo(width * 0.1, 5);
    expect(photo.y_mm).toBeCloseTo(height * 0.1, 5);
  });

  it("keeps S1 as the main image below the notes or smaller photos", () => {
    for (const n of [0, 2, 3]) {
      const [hero, ...above] = layout(n === 0 ? "hero-bottom" : `hero-bottom-${n}`).slots;
      expect(hero.id).toBe("S1");
      expect(hero.w_mm).toBe(width - 2 * margin);
      expect(hero.y_mm + hero.h_mm).toBeCloseTo(height - margin, 5);
      expect(above).toHaveLength(n);
      if (!n) expect(hero.h_mm).toBe(hero.w_mm);
      for (const photo of above) expect(photo.y_mm + photo.h_mm).toBeLessThan(hero.y_mm);
    }
  });

  it("mirrors the existing hero positions without changing photo IDs or sizes", () => {
    const pairs = [[layout("hero-plus-2"), layout("hero-bottom-2")]];
    if (id === "a5") pairs.push([templateById("a5-hero-plus-3")!, layout("hero-bottom-3")]);
    for (const [top, bottom] of pairs) {
      for (const [i, original] of top.slots.entries()) {
        const reflected = bottom.slots[i];
        expect(reflected).toEqual({ ...original, y_mm: reflected.y_mm });
        expect(reflected.y_mm).toBeCloseTo(height - original.y_mm - original.h_mm, 5);
      }
    }
  });

  it("reserves real tape widths and sticker spaces independently of photo slots", () => {
    const horizontal = layout("washi-7");
    expect(horizontal.slots).toHaveLength(2);
    expect(horizontal.guides).toMatchObject([{ kind: "washi", h_mm: 7, w_mm: width - 2 * margin }]);
    expect(horizontal.guides![0].y_mm).toBe((height - 7) / 2);

    const vertical = layout("washi-12");
    expect(vertical.slots).toHaveLength(3);
    expect(vertical.guides).toMatchObject([{ kind: "washi", w_mm: 12, h_mm: height - 2 * margin }]);
    const tape = vertical.guides![0];
    expect(width - margin - tape.x_mm - tape.w_mm).toBeGreaterThan(20);

    const decorated = layout("stickers");
    expect(decorated.slots).toHaveLength(2);
    expect(decorated.guides?.filter((g) => g.kind === "sticker")).toHaveLength(2);
    expect(decorated.guides?.find((g) => g.kind === "washi")?.h_mm).toBe(7);
  });

  it("retains an explicit variant when changing size and never selects one for existing layouts", () => {
    for (const key of variants) {
      for (const target of FORMATS) {
        expect(remapTemplate(layout(key), target.id)?.id).toBe(`${target.id}__${key}`);
      }
    }
    for (const original of TEMPLATES.filter((t) => !t.manualOnly)) {
      expect(remapTemplate(original, id)?.manualOnly, original.id).toBeFalsy();
    }
  });
});
