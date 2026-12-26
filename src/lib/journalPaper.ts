import { A4 } from "./units";

// The inch stocks run landscape so the full 100 mm ruler fits between
// the margins. These dimensions describe the printer paper, never the book.
export const JOURNAL_PAPERS = [
  { id: "a4", label: "A4", ...A4, footer_mm: 18 },
  { id: "a5", label: "A5", w_mm: 148, h_mm: 210, footer_mm: 16 },
  { id: "7x5", label: "7 × 5 in", w_mm: 177.8, h_mm: 127, footer_mm: 16 },
  { id: "6x4", label: "6 × 4 in", w_mm: 152.4, h_mm: 101.6, footer_mm: 16 },
] as const;

export type PaperSize = (typeof JOURNAL_PAPERS)[number]["id"];

/** A saved journal from before the paper picker always used A4. */
export const journalPaper = (size?: string) =>
  JOURNAL_PAPERS.find((p) => p.id === size) ?? JOURNAL_PAPERS[0];

export const SMALL_PRINT_AT_100 =
  "Print at 100% / Actual size. Check the rule measures 100 mm.";

// Separate the quantity from numeric sizes, e.g. “4 sheets (7 × 5 in)”.
export function sheetCount(n: number, size?: PaperSize) {
  const paper = journalPaper(size);
  const sheets = n === 1 ? "sheet" : "sheets";
  return paper.id === "a4" || paper.id === "a5"
    ? `${n} ${paper.label} ${sheets}`
    : `${n} ${sheets} (${paper.label})`;
}
