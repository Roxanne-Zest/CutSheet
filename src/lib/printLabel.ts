import { ptToMm } from "./units";

// Keep the ink and its white background inside one cut, even on a 5 mm
// frame. Prefer a full-size number running down a narrow photo. A gutter
// label always stays horizontal, so it never moves onto the photo.
export function printLabel(
  box: { x: number; y: number; w: number; h: number },
  label: string,
  inGap: boolean,
  bleed: number,
  // Helvetica widths for P, digits and the copy separator. This keeps the
  // on-screen guide independent of the dynamically loaded PDF library.
  textWidth = ptToMm(5) * Array.from(label).reduce((n, c) =>
    n + (c === "P" ? 0.667 : c === "." ? 0.278 : 0.556), 0),
) {
  const inset = 0.3 + bleed;
  const pad = inGap ? 0 : 0.7;
  const vertical = !inGap && box.h > box.w && textWidth + 2 * (inset + pad) > box.w;
  const room = (vertical ? box.h : box.w) - 2 * (inset + pad);
  const scale = Math.min(1, room / textWidth);
  const width = textWidth * scale;
  const x = box.x + inset;
  const y = box.y + inset;
  return {
    x, y, vertical, width, size: 5 * scale,
    textX: x + (vertical ? 0.5 : pad),
    textY: inGap ? box.y - 0.7 : y + (vertical ? pad : 2.1),
    chipW: vertical ? 2.6 : width + 2 * pad,
    chipH: vertical ? width + 2 * pad : 2.6,
  };
}
