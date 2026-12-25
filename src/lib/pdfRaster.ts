import type { Crop, Quarter, SlotShape } from "../types";
import { mmToPx } from "./units";
import { drawCropped, orientedDims } from "./raster";
import type { Source } from "./raster";

const makeCanvas = (w: number, h: number): HTMLCanvasElement => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};

export type RasterResult = {
  bytes: Uint8Array;
  widthPx: number;
  heightPx: number;
  dpi: number;
};

/**
 * Rasterise one print item to JPEG bytes at up to 300 dpi.
 *
 * Resolution is capped at what the source crop actually contains — the app
 * never invents pixels. If that lands under 300 dpi the quality dot already
 * said so at drop time.
 */
export const rasterizeItem = async (
  src: Source,
  o: {
    crop: Crop;
    rotation: Quarter;
    straighten_deg: number;
    shape: SlotShape;
    w_mm: number;
    h_mm: number;
    bleed_mm: number;
    dpi?: number;
    quality?: number;
  },
): Promise<RasterResult> => {
  const dpi = o.dpi ?? 300;
  const { iw } = orientedDims(src, o.rotation);
  const availablePx = o.crop.w * iw;

  const wantPx = mmToPx(o.w_mm, dpi);
  const finishedW = Math.max(1, Math.round(Math.min(wantPx, availablePx)));
  const pxPerMm = finishedW / o.w_mm;
  const finishedH = Math.max(1, Math.round(pxPerMm * o.h_mm));
  const bleedPx = Math.round(pxPerMm * o.bleed_mm);

  const canvas = makeCanvas(finishedW + 2 * bleedPx, finishedH + 2 * bleedPx);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not get a 2D canvas context");

  drawCropped(ctx, src, {
    crop: o.crop,
    rotation: o.rotation,
    straighten_deg: o.straighten_deg,
    shape: o.shape,
    outW: finishedW,
    outH: finishedH,
    bleedPx,
  });

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", o.quality ?? 0.92),
  );
  if (!blob) throw new Error("Could not encode the photo for the PDF");

  return {
    bytes: new Uint8Array(await blob.arrayBuffer()),
    widthPx: canvas.width,
    heightPx: canvas.height,
    dpi: pxPerMm * 25.4,
  };
};
