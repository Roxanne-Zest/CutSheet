import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { OutputSettings, PrintItem, Project } from "../types";
import { cutGuide, savingSuggestion } from "../lib/cutGuide";
import type { CutStep } from "../lib/cutGuide";
import type { PackResult } from "../lib/packer";
import { JOURNAL_PAPERS, journalPaper } from "../lib/journalPaper";
import { fitSuggestion } from "../lib/packProject";
import { round } from "../lib/units";
import { effectiveGap, labelsFitGap, labelsLandOnPhotos } from "../lib/printItems";
import type { Source } from "../lib/raster";
import { Icon } from "./Icon";
import { SheetPreview } from "./SheetPreview";
import { StudioDialog } from "./StudioDialog";
import { SlotCanvas } from "./SlotCanvas";
import "./printStudio.css";

type PrintStudioProps = {
  view: "print" | "cut";
  project: Project;
  items: PrintItem[];
  result: PackResult;
  sources: Map<string, Source>;
  onSettings: (patch: Partial<OutputSettings>) => void;
  onLocate: (item: PrintItem) => void;
  photoNames: Map<string, string>;
  index: number;
  onMove: (index: number) => void;
  needsExport: boolean;
  onView: (view: "arrange" | "print" | "cut") => void;
  navigation: ReactNode;
  output: ReactNode;
};

const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

function Switch({ label, checked, onChange }: {
  label: string; checked: boolean; onChange: (value: boolean) => void;
}) {
  return (
    <label className="print-switch check">
      {label}
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

// A partial preview could be mistaken for a complete set of cut sheets.
function PaperFit({ result, project, items, onSettings, onLocate }:
  Pick<PrintStudioProps, "result" | "project" | "items" | "onSettings" | "onLocate">
) {
  const paper = journalPaper(project.settings.paperSize);
  const repair = useMemo(() => fitSuggestion(items, project.settings), [items, project.settings]);
  const skipped = new Set(result.unplaceable.map((u) => u.itemId));
  const n = result.unplaceable.length;
  return (
    <section className="paper-fit">
      <h2 role="status">{count(n, "print")} {n === 1 ? "doesn’t" : "don’t"} fit on {paper.label}</h2>
      <p>There’s {round(result.area.w)} × {round(result.area.h)} mm for photos after margins and the ruler.
        Choose another paper size or edit the photos below.</p>
      {repair && <button className="primary" onClick={() => onSettings(repair.patch)}>{repair.label}</button>}
      <div className="paper-fit-list">
        {items.filter((p) => skipped.has(p.id)).map((p) => (
          <button key={p.id} onClick={() => onLocate(p)}>
            <span>Page {project.spreads.findIndex((s) => s.id === p.fromSpread) + 1} · {p.label}</span>
            {p.w_mm} × {p.h_mm} mm <Icon name="next" size={16} />
          </button>
        ))}
      </div>
    </section>
  );
}

function PrintSettings({ project, result, items, onSettings, onView, labelsInGap }:
  Pick<PrintStudioProps, "project" | "result" | "items" | "onSettings" | "onView"> & { labelsInGap: boolean }
) {
  const s = project.settings;
  const paper = journalPaper(s.paperSize);
  const gap = effectiveGap(s.gap_mm, s.bleed_mm);
  const tip = useMemo(() => savingSuggestion(result, items, s), [result, items, s]);
  const sheetLabel = paper.id === "a4" || paper.id === "a5" ? `${paper.label} sheet` : "sheet";
  const rotated = result.placements.filter((p) => p.rotated).length;
  return (
    <section>
      <h2>Print settings</h2>
      <label className="format-select paper-size">
        Paper size
        <select aria-label="Paper size" value={paper.id}
          onChange={(e) => onSettings({ paperSize: journalPaper(e.target.value).id })}>
          {JOURNAL_PAPERS.map((p) => (
            <option key={p.id} value={p.id}>{p.label} · {p.w_mm} × {p.h_mm} mm</option>
          ))}
        </select>
      </label>
      {result.unplaceable.length ? (
        <p className="hint warn">Printing and cutting are paused until all photos fit. Your photos keep their original sizes.</p>
      ) : <div className="report print-usage" aria-live="polite">
        <strong>{count(result.placements.length, "print")} · {count(result.sheets, sheetLabel)}</strong>
        <progress value={result.coverage} max={1} aria-label="Printable area used" />
        {(result.coverage * 100).toFixed(1)}% of printable area used
        {tip && (
          <>
            <button className="print-link" onClick={() => onSettings(tip.patch)}>
              Save {count(tip.saved, "sheet")} with {tip.patch.gap_mm === 0 ? "shared cuts" : "rotation"}
              <Icon name="next" size={15} />
            </button>
            {tip.patch.gap_mm === 0 && (
              <small>
                Uses a trimmer, rotation and no bleed.
                {s.idLabels && labelsInGap && " Numbers will move onto the photos."}
              </small>
            )}
          </>
        )}
      </div>}
      <h3>Cut settings</h3>
      <div className="print-pair">
        <button aria-pressed={gap === 0} onClick={() => onSettings({ gap_mm: 0, bleed_mm: 0 })}>
          <Icon name="ruler2" /> Trimmer
        </button>
        <button aria-pressed={gap === 3} onClick={() => onSettings({ gap_mm: 3 })}>
          <Icon name="cut" /> Scissors
        </button>
      </div>
      <div className="field">
        <span>Gap between photos · {gap} mm</span>
        <div className="seg" role="group" aria-label="Gap between photos in millimetres">
          {([0, 1, 2, 3] as const).map((g) => (
            <button key={g} className={s.gap_mm === g ? "active" : ""}
              aria-pressed={s.gap_mm === g} onClick={() => onSettings({ gap_mm: g })}>
              {g}
            </button>
          ))}
        </div>
        <p className="hint">{s.bleed_mm
          ? `Bleed needs a gap of at least ${effectiveGap(0, s.bleed_mm)} mm. Trim each edge separately.`
          : gap ? "Trim both sides of each gap." : "One cut separates two photos along a shared edge."}</p>
      </div>
      <Switch label="Rotate to fit" checked={s.allowRotate} onChange={(allowRotate) => onSettings({ allowRotate })} />
      <p className="hint">{count(rotated, "print")} turned on paper. Journal order stays the same.</p>
      <Switch label="Crop marks" checked={s.cropMarks} onChange={(cropMarks) => onSettings({ cropMarks })} />
      <Switch label="Round corners" checked={s.cornerStyle === "rounded"}
        onChange={(checked) => onSettings({ cornerStyle: checked ? "rounded" : "square" })} />
      <Switch label="Curved cut guides" checked={s.shapeGuides} onChange={(shapeGuides) => onSettings({ shapeGuides })} />
      <Switch label="0.3 mm bleed" checked={s.bleed_mm > 0}
        onChange={(checked) => onSettings({ bleed_mm: checked ? 0.3 : 0 })} />
      <Switch label="P-ID labels" checked={s.idLabels} onChange={(idLabels) => onSettings({ idLabels })} />
      {labelsLandOnPhotos(s) && (
        <p className="hint warn">P-ID numbers print on the corner of each photo. Choose a 3 mm gap or turn labels off to keep photos clear.</p>
      )}
      <button className="print-open-cut" disabled={!result.sheets || !!result.unplaceable.length} onClick={() => onView("cut")}>
        <Icon name="cut" /> Open cut guide <Icon name="next" />
      </button>
    </section>
  );
}

function CutInstructions({ step, settings }: { step: CutStep; settings: OutputSettings }) {
  if (step.kind === "across") {
    return <>
      <h2>Cut across the sheet</h2>
      <p>Check the printed rule measures 100 mm. Cut across the pink lines to make {count(step.sheet.strips.length, "strip")}. Keep the strips in order.</p>
    </>;
  }
  if (step.kind === "separate") {
    return <>
      <h2>Separate strip {step.strip.number}</h2>
      <p>Cut down the marked edges for {count(step.strip.prints.length, "print")}.{" "}
        {step.strip.prints.length > 1 && (effectiveGap(settings.gap_mm, settings.bleed_mm)
          ? "Remove the gaps between prints." : "Shared edges only need one cut.")}</p>
    </>;
  }
  return <>
    <h2>Finish strip {step.strip.number}</h2>
    <p>Trim each piece to the size below.{" "}
      {settings.bleed_mm > 0 && `Remove the extra ${settings.bleed_mm} mm from each edge. `}
      {step.strip.prints.some((p) => p.item.shape !== "rect") &&
        (settings.shapeGuides ? "Follow the printed curves." : "Curved guides are off. Follow the preview for curves.")}</p>
  </>;
}

function CutControls({ step, index, total, move, project, result, sources, onView }:
  Pick<PrintStudioProps, "project" | "result" | "sources" | "onView"> & {
    step: CutStep; index: number; total: number; move: (index: number) => void;
  }
) {
  const last = index === total - 1;
  return (
    <section>
      <div aria-live="polite" aria-atomic="true">
        <div className="print-position">Sheet {step.sheet.number} of {result.sheets} · Step {index + 1} of {total}</div>
        <progress value={index + 1} max={total} aria-label="Cut progress" />
        <CutInstructions step={step} settings={project.settings} />
      </div>
      <div className="print-pair">
        <button disabled={!index} onClick={() => move(index - 1)}><Icon name="left" /> Back</button>
        <button className="primary" onClick={() => last ? onView("arrange") : move(index + 1)}>
          {last ? "Finish" : "Next"} <Icon name={last ? "check" : "right"} />
        </button>
      </div>
      <p className="hint">{journalPaper(project.settings.paperSize).label} paper · Pink lines only appear on screen. {project.settings.cropMarks
        ? "Match them to the printed ticks." : "Printed crop marks are off."}</p>
      {step.strip && (
        <>
          <h3>In this strip</h3>
          {step.strip.prints.map(({ item, label, rotated }) => {
            const source = sources.get(item.assetId);
            return (
              <div key={label} className="strip-print">
                {source && <SlotCanvas source={source} {...item} w_px={60} h_px={60 * item.h_mm / item.w_mm} />}
                <div>
                  <strong>{label} · {item.w_mm} × {item.h_mm} mm</strong>
                  <small>Page {project.spreads.findIndex((s) => s.id === item.fromSpread) + 1}
                    {rotated && " · Turn upright"}</small>
                </div>
              </div>
            );
          })}
        </>
      )}
      <button className="print-link" onClick={() => onView("print")}>
        <Icon name="back" /> Print settings
      </button>
    </section>
  );
}

export function PrintStudio(props: PrintStudioProps) {
  const { view, project, items, result, navigation, output, onView } = props;
  const { bleed_mm, gap_mm } = project.settings;
  const steps = useMemo(() => cutGuide(result, items, bleed_mm), [result, items, bleed_mm]);
  const { index, onMove } = props;
  const step = steps[index];
  const [located, setLocated] = useState<PrintItem | null>(null);
  const image = located && props.sources.get(located.assetId);
  const rail = useRef<HTMLElement>(null);
  const zoom = useRef<HTMLDialogElement>(null);
  const [enlarged, setEnlarged] = useState(false);
  // A switch from the bottom of the settings rail should reveal step one.
  useLayoutEffect(() => { rail.current?.scrollTo(0, 0); }, [view, index]);
  const move = (next: number) => {
    if (!steps[next]) return;
    onMove(next);
  };
  const goTo = (number: number) => move(steps.findIndex((s) => s.sheet.number === number));
  const labelsInGap = labelsFitGap(effectiveGap(gap_mm, bleed_mm));
  const sheet = step?.sheet;
  const position = sheet && `Sheet ${sheet.number} of ${result.sheets}`;
  const preview = sheet && (
    <SheetPreview project={project} sources={props.sources} sheet={sheet}
      step={view === "cut" ? step : undefined} onLocate={setLocated} labelsInGap={labelsInGap} />
  );
  return (
    <>
      <aside ref={rail} className="rail right studio-print-rail">
        {props.needsExport && !result.unplaceable.length && <p className="warn" role="status">Changes since your last PDF. Export again before cutting.</p>}
        {view === "cut" && step
          ? <CutControls {...props} step={step} index={index} total={steps.length} move={move} />
          : <PrintSettings {...props} labelsInGap={labelsInGap} />}
        {output}
      </aside>
      <main className="studio-stage studio-print-stage">
        {navigation}
        {result.unplaceable.length ? (
          <PaperFit {...props} />
        ) : !sheet ? (
          <div className="empty-state">
            <p>No photos on paper yet.</p>
            <button onClick={() => onView("arrange")}>Return to journal</button>
          </div>
        ) : (
          <>
            <div className="print-desk">{preview}</div>
            <p className="hint">Select a print to find it in your journal.</p>
            <div className="sheet-pager">
              {view === "print" && result.sheets > 1 &&
                <button aria-label="Previous sheet" disabled={sheet.number === 1}
                  onClick={() => goTo(sheet.number - 1)}><Icon name="left" /></button>}
              <strong aria-live="polite">{position}</strong>
              {view === "print" && result.sheets > 1 &&
                <button aria-label="Next sheet" disabled={sheet.number === result.sheets}
                  onClick={() => goTo(sheet.number + 1)}><Icon name="right" /></button>}
              <span>{count(sheet.strips.reduce((n, s) => n + s.prints.length, 0), "print")}</span>
              <button aria-label="Enlarge sheet" onClick={() => {
                setEnlarged(true);
                zoom.current?.showModal();
              }}><Icon name="fit" /></button>
            </div>
            <dialog className="sheet-zoom" ref={zoom} aria-label={position} onClose={() => setEnlarged(false)}>
              <div>
                <strong>{position}</strong>
                <button aria-label="Close" onClick={() => zoom.current?.close()}><Icon name="close" /></button>
              </div>
              {enlarged && preview}
            </dialog>
          </>
        )}
      </main>
      {located && (
        <StudioDialog title="Where it goes" onClose={() => setLocated(null)}>
          <div className="print-check">
            {image && <div className="located-photo">
              <SlotCanvas source={image} {...located} w_px={220} h_px={220 * located.h_mm / located.w_mm} />
            </div>}
            <strong>{located.label} · Page {project.spreads.findIndex((s) => s.id === located.fromSpread) + 1}
              {" · "}{located.w_mm} × {located.h_mm} mm</strong>
            <p>{props.photoNames.get(located.assetId)}</p>
            <div className="row wrap">
              <button onClick={() => setLocated(null)}>Back to sheet</button>
              <button className="primary grow" onClick={() => props.onLocate(located)}>Edit in journal</button>
            </div>
          </div>
        </StudioDialog>
      )}
    </>
  );
}
