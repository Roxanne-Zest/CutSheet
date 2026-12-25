import type { PrintItem } from "../types";
import { defaultPackOptions, pack, toPackUnits } from "./packer";
import type { PackOptions, PackResult } from "./packer";
import { effectiveGap, printedSize } from "./printItems";

/** Pack the project's print items onto A4, honouring gap and bleed. */
export const packProject = (
  items: PrintItem[],
  gap_mm: number,
  bleed_mm: number,
  allowRotate: boolean,
): { result: PackResult; options: PackOptions } => {
  const gap = effectiveGap(gap_mm, bleed_mm);
  const options = defaultPackOptions(gap, allowRotate);
  const printed = items.map((i) => {
    const s = printedSize(i, bleed_mm);
    return { ...i, w_mm: s.w, h_mm: s.h };
  });
  return { result: pack(toPackUnits(printed), options), options };
};
