import type { OutputSettings, PrintItem } from "../types";
import { JOURNAL_PAPERS, journalPaper, type PaperSize } from "./journalPaper";
import { defaultPackOptions, pack, toPackUnits } from "./packer";
import type { PackOptions, PackResult } from "./packer";
import { effectiveGap, printedSize } from "./printItems";

/** Use the same sheet, gap and bleed for the preview, cut guide and PDF. */
export const packProject = (
  items: PrintItem[],
  gap_mm: number,
  bleed_mm: number,
  allowRotate: boolean,
  paperSize?: PaperSize,
): { result: PackResult; options: PackOptions } => {
  const gap = effectiveGap(gap_mm, bleed_mm);
  const options = defaultPackOptions(gap, allowRotate, paperSize);
  const printed = items.map((i) => {
    const s = printedSize(i, bleed_mm);
    return { ...i, w_mm: s.w, h_mm: s.h };
  });
  const units = toPackUnits(printed);
  const result = pack(units, options);
  // On 7 × 5 paper, for example, two 61.5 × 92.5 mm prints can sit
  // side by side but cannot stack. Keep the original order on ties.
  if (journalPaper(paperSize).id !== "a4" && allowRotate && result.sheets > 1 && !result.unplaceable.length) {
    const narrow = { ...options, preferNarrow: true };
    const alternative = pack(units, narrow);
    if (!alternative.unplaceable.length && alternative.sheets < result.sheets) {
      return { result: alternative, options: narrow };
    }
  }
  return { result, options };
};

/** A one-click repair must fit every copy at its original size. */
export function fitSuggestion(items: PrintItem[], s: OutputSettings) {
  const current = journalPaper(s.paperSize);
  const fits = (paperSize: PaperSize, rotate = s.allowRotate) =>
    !packProject(items, s.gap_mm, s.bleed_mm, rotate, paperSize).result.unplaceable.length;
  if (!s.allowRotate && fits(current.id, true)) {
    return { label: "Turn on Rotate to fit", patch: { allowRotate: true } };
  }
  // Test other stocks, as A5 is taller but narrower than 7 × 5 in.
  for (const p of [...JOURNAL_PAPERS].reverse()) {
    if (p.id !== current.id && fits(p.id)) {
      return { label: `Use ${p.label} paper`, patch: { paperSize: p.id } };
    }
  }
  return null;
}
