import type { OutputSettings, PrintItem } from "../types";
import type { PackResult } from "./packer";
import { packProject } from "./packProject";
import { printedSize } from "./printItems";
import { round } from "./units";

export type GuidePrint = {
  item: PrintItem;
  label: string;
  rotated: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
};

export type Strip = {
  number: number;
  top: number;
  bottom: number;
  verticals: number[];
  prints: GuidePrint[];
};

export type GuideSheet = {
  number: number;
  strips: Strip[];
  horizontals: number[];
};

export type CutStep = { sheet: GuideSheet } & (
  | { kind: "across"; strip?: never }
  | { kind: "separate" | "finish"; strip: Strip }
);

// The PDF puts ticks on coincident edges only once, at 0.01 mm precision.
const edges = (values: number[]) =>
  [...new Set(values.map((n) => round(n, 2)))].sort((a, b) => a - b);

/**
 * The packer returns placements in sheet, shelf and x order. Walk those
 * shelves directly. The cuts across a sheet always follow the tallest
 * print on the shelf, even if the last print is shorter.
 */
export function cutGuide(result: PackResult, items: PrintItem[], bleed: number): CutStep[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const sheets: GuideSheet[] = [];

  for (const p of result.placements) {
    const item = byId.get(p.itemId);
    if (!item) throw new Error("Missing photo in the cut guide.");
    let sheet = sheets.at(-1);
    if (!sheet || sheet.number !== p.sheet) {
      sheet = { number: p.sheet, strips: [], horizontals: [] };
      sheets.push(sheet);
    }
    let strip = sheet.strips.at(-1);
    if (!strip || strip.top !== p.y_mm) {
      strip = {
        number: sheet.strips.length + 1,
        top: p.y_mm,
        bottom: p.y_mm,
        verticals: [],
        prints: [],
      };
      sheet.strips.push(strip);
    }
    const printed = printedSize(item, bleed);
    const w = p.rotated ? printed.h : printed.w;
    const h = p.rotated ? printed.w : printed.h;
    strip.bottom = Math.max(strip.bottom, p.y_mm + h);
    strip.prints.push({
      item,
      label: item.copies > 1 ? `${item.label}.${p.copy}` : item.label,
      rotated: p.rotated,
      x: p.x_mm,
      y: p.y_mm,
      w,
      h,
    });
  }

  const steps: CutStep[] = [];
  for (const sheet of sheets) {
    sheet.horizontals = edges(sheet.strips.flatMap((s) => [s.top, s.bottom]));
    steps.push({ kind: "across", sheet });
    for (const strip of sheet.strips) {
      strip.verticals = edges(strip.prints.flatMap((p) => [p.x, p.x + p.w]));
      steps.push({ kind: "separate", sheet, strip });
      const needsTrim = strip.prints.some(
        (p) => p.item.shape !== "rect" || p.y + p.h < strip.bottom - 1e-6,
      );
      if (bleed > 0 || needsTrim) steps.push({ kind: "finish", sheet, strip });
    }
  }
  return steps;
}

/** Prefer preserving the chosen gap and bleed when rotation alone saves a sheet. */
export function savingSuggestion(result: PackResult, items: PrintItem[], settings: OutputSettings) {
  const { allowRotate, gap_mm, bleed_mm } = settings;
  if (result.sheets < 2 || result.unplaceable.length) return null;
  const options: Partial<OutputSettings>[] = [];
  if (!allowRotate) options.push({ allowRotate: true });
  if (gap_mm || bleed_mm) options.push({ allowRotate: true, gap_mm: 0, bleed_mm: 0 });
  for (const patch of options) {
    const next = packProject(items, patch.gap_mm ?? gap_mm, patch.bleed_mm ?? bleed_mm, true, settings.paperSize).result;
    if (!next.unplaceable.length && next.sheets < result.sheets) {
      return { patch, saved: result.sheets - next.sheets };
    }
  }
  return null;
}
