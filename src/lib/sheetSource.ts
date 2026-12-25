import { modules } from "./deferred";
import type { SizerSource } from "./sizerPdf";

/**
 * Loading a sticker sheet.
 *
 * Three input types, one shape out: pixels to measure on screen, bytes to embed
 * in the output, and — for PDFs only — the physical size the file already
 * claims, which is usually the answer without any measuring at all.
 */

/** Resolution the PDF preview is rasterised at, for the measure tool. */
export const PDF_PREVIEW_DPI = 200;

export type LoadedSheet = {
  name: string;
  /** What the measure tool draws and samples. */
  bitmap: CanvasImageSource;
  w_px: number;
  h_px: number;
  /** What goes into the output PDF. */
  source: SizerSource;
  /**
   * The size the file itself declares, if it declares one. A PDF always does;
   * a PNG or JPEG does not carry anything trustworthy, so this stays undefined.
   */
  declared?: { w_mm: number; h_mm: number; from: string };
  pages?: number;
};

export const isPdf = (file: File): boolean =>
  file.type === "application/pdf" || /\.pdf$/i.test(file.name);

/** Load pdf-lib only for PDFs. PNG and JPEG use the browser's image decoder. */
export const pdfPageSize = async (bytes: Uint8Array, pageIndex = 0) => {
  const reader = await modules.sheetPdfSize().catch(() => {
    throw new Error("Could not load the PDF reader. Check your connection and try again.");
  });
  return reader.pdfPageSize(bytes, pageIndex);
};

const loadImage = async (file: File): Promise<LoadedSheet> => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const bitmap = await createImageBitmap(file);
  return {
    name: file.name,
    bitmap,
    w_px: bitmap.width,
    h_px: bitmap.height,
    source: { kind: "image", bytes, mime: file.type || "image/png" },
  };
};

/**
 * Rasterise page one for the measure tool, but keep the original bytes so the
 * output stays vector. pdfjs is loaded on demand — most people drop a PNG and
 * should not pay for a PDF renderer they never open.
 */
const loadPdf = async (file: File, pageIndex: number): Promise<LoadedSheet> => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const [declared, pdfjs] = await Promise.all([
    pdfPageSize(bytes, pageIndex),
    modules.pdfReader().catch(() => {
      throw new Error("Could not load the PDF preview. Check your connection and try again.");
    }),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();

  // pdfjs takes ownership of the buffer it is handed, so give it a copy.
  const task = pdfjs.getDocument({ data: bytes.slice() });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(Math.min(pageIndex + 1, doc.numPages));
    const viewport = page.getViewport({ scale: PDF_PREVIEW_DPI / 72 });

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Could not get a 2D canvas context");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;

    return {
      name: file.name,
      bitmap: canvas,
      w_px: canvas.width,
      h_px: canvas.height,
      source: { kind: "pdf", bytes, pageIndex, rotation: declared.rotation },
      declared: { w_mm: declared.w_mm, h_mm: declared.h_mm, from: "the PDF's own page size" },
      pages: declared.pages,
    };
  } finally {
    // The canvas and original bytes are all the editor keeps.
    await task.destroy();
  }
};

export const loadSheet = async (file: File, pageIndex = 0): Promise<LoadedSheet> =>
  isPdf(file) ? loadPdf(file, pageIndex) : loadImage(file);

/**
 * The measurement a declared size implies, so "use the size the file says" and
 * "measure it yourself" produce the same kind of answer downstream.
 */
export const measurementFromDeclared = (
  declared: { w_mm: number },
  w_px: number,
): { measured_px: number; target_mm: number } => ({
  measured_px: w_px,
  target_mm: declared.w_mm,
});
