import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { APP_NAME } from "../app";
import { A4, mmToPt, round } from "../units";
import { INK, MUTED, PRINT_AT_100, RULER_CHECK, drawRuler100, makeDraw } from "../pdfDraw";
import { ringPath } from "./exportPath";
import { SILHOUETTE, pdfPlacement } from "./pdfFit";
import type { PdfExportInput } from "./exportPath";

const drawRegistrationMarks = (d: ReturnType<typeof makeDraw>): void => {
  const { margin_mm: m, squareSize_mm: sq, legLength_mm: leg, legWidth_mm: lw } = SILHOUETTE;
  const right = A4.w_mm - m;
  const bottom = A4.h_mm - m;

  // Top-left: a solid square.
  d.fillRect(m, m, sq, sq, INK);

  // Top-right: an L opening down-left.
  d.fillRect(right - leg, m, leg, lw, INK);
  d.fillRect(right - lw, m, lw, leg, INK);

  // Bottom-left: an L opening up-right.
  d.fillRect(m, bottom - lw, leg, lw, INK);
  d.fillRect(m, bottom - leg, lw, leg, INK);
};

/**
 * PDF — either a Silhouette print-and-cut sheet, or a plain print-and-trim page
 * with the path as a hairline guide.
 */
export const renderPathPdf = async (o: PdfExportInput): Promise<Uint8Array> => {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${o.name} — ${APP_NAME} cut path`);
  pdf.setProducer(APP_NAME);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const page = pdf.addPage([mmToPt(A4.w_mm), mmToPt(A4.h_mm)]);
  const d = makeDraw(page, A4.h_mm);

  if (o.registrationMarks) drawRegistrationMarks(d);

  const { x, y } = pdfPlacement(o.w_mm, o.h_mm, o.registrationMarks);

  if (o.artworkPng) {
    const img = await pdf.embedPng(o.artworkPng);
    d.image(img, x, y, o.w_mm, o.h_mm);
  }

  // The cut path itself, as a hairline in the same place as the artwork.
  const shifted = o.polys.map((p) => ({
    outer: p.outer.map((q) => ({ x: q.x + x, y: q.y + y })),
    holes: p.holes.map((h) => h.map((q) => ({ x: q.x + x, y: q.y + y }))),
  }));
  for (const poly of shifted) {
    for (const ring of [poly.outer, ...poly.holes]) {
      page.drawSvgPath(
        ringPath(ring.map((q) => ({ x: mmToPt(q.x), y: mmToPt(q.y) }))),
        {
          x: 0,
          y: mmToPt(A4.h_mm),
          borderColor: rgb(0.85, 0.1, 0.1),
          borderWidth: 0.25,
        },
      );
    }
  }

  // Leave 4 mm between the lower-left registration mark and the footer.
  const left = o.registrationMarks ? SILHOUETTE.margin_mm + SILHOUETTE.legLength_mm + 4 : 12;
  const details = `${round(o.w_mm, 1)} x ${round(o.h_mm, 1)} mm · cut path in red${
    o.registrationMarks ? " · Silhouette registration marks (test cut before trusting)" : ""
  }`;
  const caption = `${o.name} · ${details}`;
  // Keep the test-cut warning readable even if a long filename would push it off the page.
  const omitName = o.registrationMarks && left + d.textW(caption, font, 6.5) > A4.w_mm - SILHOUETTE.margin_mm;
  d.text(PRINT_AT_100, left, A4.h_mm - 18, bold, 7);
  d.text(omitName ? details : caption, left, A4.h_mm - 14, font, 6.5, MUTED);
  drawRuler100(d, font, left, A4.h_mm - 11, 20);
  d.text(RULER_CHECK, left, A4.h_mm - 1.5, font, 5.5, MUTED);

  return pdf.save();
};
