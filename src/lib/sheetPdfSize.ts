import { PDFDocument } from "pdf-lib";
import { ptToMm, round } from "./units";

/** Read the original PDF units and rotation independently of preview resolution. */
export const pdfPageSize = async (
  bytes: Uint8Array,
  pageIndex = 0,
): Promise<{ w_mm: number; h_mm: number; pages: number; rotation: number }> => {
  const doc = await PDFDocument.load(bytes);
  const page = doc.getPage(Math.min(pageIndex, doc.getPageCount() - 1));
  const { width, height } = page.getSize();
  const rotation = (page.getRotation().angle % 360 + 360) % 360;
  const swap = rotation === 90 || rotation === 270;
  return {
    rotation,
    w_mm: round(ptToMm(swap ? height : width), 4),
    h_mm: round(ptToMm(swap ? width : height), 4),
    pages: doc.getPageCount(),
  };
};
