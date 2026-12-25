import { MM_PER_INCH } from "../units";
import type { Bounds } from "./trace";

export type ArtworkFrame = {
  w: number;
  h: number;
  pxPerMm: number;
  // Position of the top-left of the original image within this canvas, in pixels.
  ox: number;
  oy: number;
};

type SourceSize = { w: number; h: number };

const frame = (box: Bounds, pxPerMm: number): ArtworkFrame => ({
  w: Math.max(1, Math.round(box.w * pxPerMm)),
  h: Math.max(1, Math.round(box.h * pxPerMm)),
  pxPerMm,
  ox: -box.x * pxPerMm,
  oy: -box.y * pxPerMm,
});

/** Keep the source in view, leaving room for the outline even outside the image. */
export function previewFrame(work: SourceSize, widthMm: number, cut: Bounds): ArtworkFrame {
  const heightMm = widthMm * work.h / work.w;
  const padding = Math.max(widthMm, heightMm, cut.w, cut.h) * 0.02;
  const x = Math.min(0, cut.x - padding);
  const y = Math.min(0, cut.y - padding);
  const w = Math.max(widthMm, cut.x + cut.w + padding) - x;
  const h = Math.max(heightMm, cut.y + cut.h + padding) - y;
  return frame({ x, y, w, h }, Math.min(work.w / w, work.h / h));
}

/** The PNG has exactly the requested path bounds, with no preview padding. */
export function exportFrame(full: SourceSize, widthMm: number, edge: Bounds): ArtworkFrame {
  const pxPerMm = Math.max(300 / MM_PER_INCH, full.w / widthMm);
  const out = frame(edge, pxPerMm);
  // Canvas, source + output RGBA buffers and three masks need ~15 bytes/px.
  // Stop before allocating a gigabyte, or exceeding the canvas edge limit.
  const pixels = out.w * out.h;
  if (!Number.isFinite(pixels) || pixels > 64 * 1024 * 1024 || Math.max(out.w, out.h) > 32767) {
    throw new Error(
      "This image is too large to export at full resolution. Check the width, reduce the border or choose a smaller source file.",
    );
  }
  return out;
}
