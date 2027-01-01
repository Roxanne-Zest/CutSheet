import { useEffect, useRef, type CSSProperties } from "react";
import type { PrintItem, Project } from "../types";
import type { CutStep, GuidePrint, GuideSheet } from "../lib/cutGuide";
import { drawCropped } from "../lib/raster";
import type { Source } from "../lib/raster";
import { shapeSvgPath } from "../lib/pdfPaths";
import { journalPaper, SMALL_PRINT_AT_100 } from "../lib/journalPaper";
import { ptToMm } from "../lib/units";
import { printLabel } from "../lib/printLabel";
import { PRINT_AT_100, RULER_CHECK } from "../lib/printInstructions";

// Bounded screen resolution. The PDF rasteriser chooses its own print resolution.
const PX_PER_MM = 6;

function PrintCanvas({ item, source, bleed }: { item: PrintItem; source: Source; bleed: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const w = item.w_mm * PX_PER_MM;
  const h = item.h_mm * PX_PER_MM;
  const edge = PX_PER_MM * bleed;
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    drawCropped(ctx, source, { ...item, outW: w, outH: h, bleedPx: edge });
  }, [item, source, w, h, edge]);
  return <canvas ref={ref} width={Math.round(w + edge * 2)} height={Math.round(h + edge * 2)} />;
}

function CropMarks({ sheet, width }: { sheet: GuideSheet; width: number }) {
  return (
    <g fill="none" stroke="#172432" strokeWidth={0.21}>
      {sheet.horizontals.map((y) => (
        <path key={y} d={`M1 ${y}h3.2 M${width - 1} ${y}h-3.2`} />
      ))}
      {sheet.strips.map((row) => (
        <path key={row.number} d={row.verticals.map((x) =>
          `M${x} ${row.top}v1.6 M${x} ${row.bottom}v-1.6`).join(" ")} />
      ))}
    </g>
  );
}

/** Reuse the PDF's rotated outlines. Its paths are in points, the viewBox is in mm. */
function outline(p: GuidePrint, shape = p.item.shape) {
  const { w_mm, h_mm } = p.item;
  return shapeSvgPath(shape, p.x + (p.w - w_mm) / 2, p.y + (p.h - h_mm) / 2,
    w_mm, h_mm, p.rotated ? 90 : 0);
}

function Highlight({ step, width }: { step: CutStep; width: number }) {
  if (step.kind === "across") {
    return step.sheet.horizontals.map((y) => <path key={y} d={`M0 ${y}H${width}`} />);
  }
  if (step.kind === "separate") {
    const { verticals, top, bottom } = step.strip;
    return verticals.map((x) => <path key={x} d={`M${x} ${top}V${bottom}`} />);
  }
  return step.strip.prints.map((p) => (
    <path key={p.label} transform={`scale(${ptToMm(1)})`} d={outline(p)} vectorEffect="non-scaling-stroke" />
  ));
}

type PreviewProps = {
  project: Project;
  sheet: GuideSheet;
  step?: CutStep;
  sources: Map<string, Source>;
  onLocate: (item: PrintItem) => void;
  labelsInGap: boolean;
};

export function SheetPreview({ project, sheet, step, sources, onLocate, labelsInGap }: PreviewProps) {
  const { bleed_mm, idLabels, shapeGuides, cropMarks } = project.settings;
  const paper = journalPaper(project.settings.paperSize);
  const { w_mm: width, h_mm: height } = paper;
  const prints = sheet.strips.flatMap((s) => s.prints);
  return (
    <div className="studio-sheet" role="group" aria-label={`${paper.label} sheet ${sheet.number}`}
      style={{ aspectRatio: `${width} / ${height}`, "--sheet-ratio": width / height } as CSSProperties}>
      {prints.map((p) => {
        const { item, rotated } = p;
        const source = sources.get(item.assetId);
        const page = project.spreads.findIndex((s) => s.id === item.fromSpread) + 1;
        const description = `${p.label} · ${item.w_mm} × ${item.h_mm} mm · Find on page ${page}`;
        return (
          <button
            key={p.label}
            title={description}
            aria-label={description}
            className="sheet-photo"
            style={{
              left: `${(p.x + p.w / 2) * 100 / width}%`,
              top: `${(p.y + p.h / 2) * 100 / height}%`,
              width: `${(rotated ? p.h : p.w) * 100 / width}%`,
              height: `${(rotated ? p.w : p.h) * 100 / height}%`,
              transform: `translate(-50%, -50%) rotate(${rotated ? 90 : 0}deg)`,
            }}
            onClick={() => onLocate(item)}
          >
            {source ? <PrintCanvas source={source} item={item} bleed={bleed_mm} /> : p.label}
          </button>
        );
      })}
      <svg aria-hidden="true" viewBox={`0 0 ${width} ${height}`}>
        {cropMarks && <CropMarks sheet={sheet} width={width} />}
        <g transform={`scale(${ptToMm(1)})`} fill="none" stroke="#8252bc" strokeWidth=".55" strokeDasharray="1.6">
          {prints.map((p) => (
            <g key={p.label}>
              {shapeGuides && p.item.shape !== "rect" && <path d={outline(p)} />}
              {bleed_mm > 0 && <path d={outline(p, "rect")} />}
            </g>
          ))}
        </g>
        {prints.map((p) => {
          if (step?.strip && !step.strip.prints.includes(p)) {
            return <rect key={p.label} x={p.x} y={p.y} width={p.w} height={p.h} fill="#fff" opacity=".8" />;
          }
          if (!idLabels && !step?.strip) return null;
          const id = printLabel(p, p.label, labelsInGap, bleed_mm);
          return (
            <g key={p.label}>
              {!labelsInGap && <rect x={id.x} y={id.y} width={id.chipW} height={id.chipH} fill="white" opacity=".82" />}
              <text x={id.textX} y={id.textY} fontSize={ptToMm(id.size)} fill="#172432"
                textLength={id.width} lengthAdjust="spacingAndGlyphs"
                transform={id.vertical ? `rotate(90 ${id.textX} ${id.textY})` : undefined}>{p.label}</text>
            </g>
          );
        })}
        {paper.id === "a4" ? <g fontSize="2.2" fill="#293f58">
          <text x="5" y="282">{PRINT_AT_100}</text>
          <path stroke="#263752" strokeWidth=".18" d="M5 285h100 M5 285v3 M55 285v3 M105 285v3" />
          <text x="5" y="291">0</text>
          <text x="105" y="291" textAnchor="end">100 mm</text>
          <text x="5" y="295">{RULER_CHECK}</text>
          <text x={width - 6} textAnchor="end" y="286">Sheet {sheet.number}</text>
        </g> : (
          <g fontSize="2.2" fill="#293f58" transform={`translate(0 ${height - 12})`}>
            <text x="7" y="-1.5">{SMALL_PRINT_AT_100}</text>
            <path stroke="#263752" strokeWidth=".18" d="M7 0h100 M7 0v3 M57 0v3 M107 0v3" />
            <text x="7" y="6.5">0</text>
            <text x="107" y="6.5" textAnchor="end">100 mm</text>
            <text x={width - 5} textAnchor="end" y="2">Sheet {sheet.number}</text>
            <text x={width - 5} textAnchor="end" y="6">{paper.label}</text>
          </g>
        )}
        {step && <g className="cut-highlight"><Highlight step={step} width={width} /></g>}
      </svg>
    </div>
  );
}
