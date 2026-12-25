import { PDFDocument, StandardFonts } from "pdf-lib";
import { APP_NAME } from "./app";
import { A4, MM_PER_INCH, mmToPt } from "./units";
import type { RefCardOptions, RefCardPlan } from "./refCard";
import {
  ALARM,
  HAIRLINE,
  INK,
  MUTED,
  PRINT_AT_100,
  RULER_CHECK,
  drawInchBar,
  drawRuler100,
  makeDraw,
} from "./pdfDraw";
import { shapeSvgPath } from "./pdfPaths";

/** Draw the same plan shown in the preview, with the card's exact dimensions. */
export const renderReferenceCard = async (
  o: RefCardOptions,
  plan: RefCardPlan,
  margin: number,
  punchBleed: number,
): Promise<Uint8Array> => {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${APP_NAME} — scale reference card`);
  pdf.setProducer(APP_NAME);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const page = pdf.addPage([mmToPt(A4.w_mm), mmToPt(A4.h_mm)]);
  const d = makeDraw(page, A4.h_mm);

  // ---- header
  d.text(o.title ?? "Scale reference card", margin, 16, bold, 14);
  d.text('PRINT AT 100% / ACTUAL SIZE - turn off "Fit to page"', margin, 22.5, bold, 9, ALARM);
  d.text(PRINT_AT_100, margin, 27.5, font, 7, MUTED);

  // ---- shapes
  for (const s of plan.sections) {
    d.text(s.title.toUpperCase(), margin, s.y_mm, bold, 7, MUTED);
  }

  for (const s of plan.shapes) {
    if (s.kind === "circle") {
      // Outline only, hairline — ink spread would defeat the whole exercise.
      d.path(shapeSvgPath("circle", s.x_mm, s.y_mm, s.d_mm, s.d_mm), INK, 0.25);
      d.textCentered(s.caption, s.x_mm + s.d_mm / 2, s.y_mm + s.d_mm + 3.2, font, 6.5);
      if (s.sub) {
        d.textCentered(s.sub, s.x_mm + s.d_mm / 2, s.y_mm + s.d_mm + 6, font, 5.5, MUTED);
      }
      // A centre cross gives you something to line the punch up against.
      const cx = s.x_mm + s.d_mm / 2;
      const cy = s.y_mm + s.d_mm / 2;
      d.line(cx - 1.2, cy, cx + 1.2, cy, 0.2, HAIRLINE);
      d.line(cx, cy - 1.2, cx, cy + 1.2, 0.2, HAIRLINE);
    } else {
      d.path(shapeSvgPath("rect", s.x_mm, s.y_mm, s.s_mm, s.s_mm), INK, 0.25);
      d.textCentered(s.caption, s.x_mm + s.s_mm / 2, s.y_mm + s.s_mm + 3.2, font, 6.5);
    }
  }

  // ---- the punch note, which is the bit people get wrong
  const noteY = plan.noteY_mm;
  d.text("PUNCH BLEED", margin, noteY, bold, 7, MUTED);
  d.text(
    `Print the circle ${punchBleed} mm larger than your punch. A 12 mm punch on a 12 mm printed circle`,
    margin,
    noteY + 4.5,
    font,
    7,
  );
  d.text(
    "leaves a white rim if you are even slightly off centre; on a 12.5 mm circle the punch lands inside the ink every time.",
    margin,
    noteY + 8.2,
    font,
    7,
  );
  if (o.punchMode) {
    d.text(
      `Punch mode is on: each circle is labelled by the punch it suits and drawn ${punchBleed} mm larger.`,
      margin,
      noteY + 11.9,
      bold,
      7,
      ALARM,
    );
  }

  // ---- calibration furniture
  drawInchBar(d, font, margin, plan.inchBarY_mm);
  drawRuler100(d, font, margin, plan.rulerY_mm, 20);
  d.text(
    "Measure the 100 mm ruler. If it isn't 100 mm, your printer is scaling.",
    margin,
    plan.rulerY_mm + 12,
    bold,
    7.5,
  );
  d.text(RULER_CHECK, margin, plan.rulerY_mm + 16, font, 6, MUTED);
  d.text(
    `1 inch = ${MM_PER_INCH} mm exactly. ${APP_NAME} — scale reference card.`,
    margin,
    plan.rulerY_mm + 20,
    font,
    6,
    MUTED,
  );

  for (const [i, w] of plan.warnings.entries()) {
    d.text(w, margin, noteY - 6 - i * 4, font, 7, ALARM);
  }

  return pdf.save();
};
