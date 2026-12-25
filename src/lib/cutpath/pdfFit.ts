import { A4 } from "../units";

/**
 * Silhouette registration marks.
 *
 * The geometry below follows the published Silhouette layout — a filled square
 * at top-left and an L-bracket at top-right and bottom-left — but the exact
 * dimensions vary between Studio versions and machines, and this has not been
 * verified against a real cut. Treat it as a starting point and run a test cut
 * before trusting it with a whole sheet.
 */
export const SILHOUETTE = {
  margin_mm: 15,
  squareSize_mm: 5,
  legLength_mm: 20,
  legWidth_mm: 5,
} as const;

// The artwork sits above the instructions and 100 mm rule. On a marked
// sheet, keep it between the top and bottom brackets with 4 mm clearance.
const FOOTER_MM = 30;
const TRIM_MARGIN_MM = 12;
const MARK_INSET_MM = SILHOUETTE.margin_mm + SILHOUETTE.legLength_mm + 4;

const topMargin = (marks: boolean) => marks ? MARK_INSET_MM : TRIM_MARGIN_MM;

export const pdfPlacement = (w: number, h: number, marks: boolean) => ({
  x: (A4.w_mm - w) / 2,
  y: Math.max(topMargin(marks), (A4.h_mm - FOOTER_MM - h) / 2),
});

/** Check the finished cut bounds, including the border, before rasterising. */
export const pdfFitError = (w: number, h: number, marks: boolean): string | null => {
  const side = marks ? SILHOUETTE.margin_mm : TRIM_MARGIN_MM;
  const bottom = marks ? Math.max(FOOTER_MM, MARK_INSET_MM) : FOOTER_MM;
  const maxWidth = A4.w_mm - 2 * side;
  const maxHeight = A4.h_mm - topMargin(marks) - bottom;
  if (w > 0 && w <= maxWidth && h > 0 && h <= maxHeight) return null;
  const name = marks ? "A4 Silhouette PDF" : "A4 trim guide";
  return `The ${name} needs a finished cut within ${maxWidth} × ${maxHeight} mm. Reduce the image width or border, or use SVG or PNG to keep this size.`;
};
