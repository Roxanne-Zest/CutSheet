import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Crop, FrameWidth, JournalFormat, PrintItem, Project, Spread } from "../types";
import { resolveShape, spreadTemplate } from "../lib/printItems";
import type { Source } from "../lib/raster";
import { Icon } from "./Icon";
import { SpreadView } from "./SpreadView";
import "./journalBook.css";

export type SlotRef = { spreadId: string; slotId: string };

type Props = {
  project: Project;
  format: JournalFormat;
  spreadId: string;
  slotId: string | null;
  sources: Map<string, Source>;
  items: PrintItem[];
  onSelect: (target: SlotRef) => void;
  onDrop: (target: SlotRef, assetId: string) => void;
  onSwap: (from: SlotRef, to: SlotRef) => void;
  onCrop: (target: SlotRef, crop: Crop) => void;
  onResize?: (size: FrameWidth) => void;
  cornerHandles?: boolean;
  onPage: (id: string) => void;
  onMove: (id: string, index: number) => void;
  swapping: boolean;
  overview: boolean;
  onOverview: (open: boolean) => void;
  sample: boolean;
  toolbar: ReactNode;
};

// Only the sample journal has stationery. These marks never enter a print item.
function Postcard({ last }: { last: boolean }) {
  return (
    <div aria-hidden="true" className="jb-postcard">
      <span className="jb-tape" />
      <div className="jb-script">
        {last ? "After dark" : "Amalfi Coast"}
        <svg viewBox="0 0 200 24" fill="none">
          <path d="M12 14Q78 4 185 10Q138 11 40 19" stroke="var(--rust)" strokeWidth="3.5" strokeLinejoin="round" />
        </svg>
      </div>
      <div className="jb-date">{last ? "Positano, Italy" : "12 – 15 June"}</div>
      <svg className="jb-stamp" viewBox="0 0 155 82" fill="none" stroke="currentColor" strokeWidth="1.5">
        <circle cx="109" cy="41" r="34" />
        <circle cx="109" cy="41" r="30" />
        <path d="M80 35h58m-58 13h58M4 29q11-6 25 0t25 0t25 0m-75 9q11-6 25 0t25 0t25 0m-75 9q11-6 25 0t25 0t25 0m-75 9q11-6 25 0t25 0t25 0" />
        <g fill="currentColor" stroke="none" textAnchor="middle" fontWeight="bold" fontSize="9">
          <text x="109" y="30">ITALIA</text>
          <text x="109" y="45">AMALFI</text>
          <text x="109" y="60">★</text>
        </g>
      </svg>
      <img src={last ? "/studio/sun.svg" : "/studio/lemon.svg"} alt="" draggable={false} />
    </div>
  );
}

const PAGE_DRAG = "application/x-journal-page";

export function JournalBook(props: Props) {
  const { project, format, spreadId, slotId, overview, onPage, onOverview, onMove } = props;
  const { spreads } = project;
  const count = spreads.length;
  const active = Math.max(0, spreads.findIndex((s) => s.id === spreadId));
  const left = active - (active % 2);
  const canvas = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [paired, setPaired] = useState(false);
  const [moving, setMoving] = useState<string | null>(null);

  // Fit the paper to the available space, including when the inspector opens.
  // Only the screen scale changes. The template still owns the printed size.
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([{ contentRect: { width, height } }]) =>
      setSize({ width, height }),
    );
    observer.observe(canvas.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    strip.current?.querySelector(".active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, overview]);

  const labels = useMemo(() => {
    const all = new Map<string, Map<string, string>>();
    for (const item of props.items) {
      const page = all.get(item.fromSpread) ?? new Map<string, string>();
      page.set(item.fromSlot, item.label);
      all.set(item.fromSpread, page);
    }
    return all;
  }, [props.items]);

  const { page_w_mm: w, page_h_mm: h } = format;
  const narrow = size.width < 540;
  const focusFrame = narrow && props.onResize && !props.cornerHandles && !overview;
  // Keep both targets visible during a swap. The page strip remains
  // available when reading a single page on a phone or portrait tablet.
  const compactBook = size.width < 600 && !overview && !props.swapping;
  const single = focusFrame || (compactBook && (!paired || count === 1));
  const bookScale = single ? Math.max(0.4, Math.min((size.width - 48) / w, (size.height - 48) / h)) : Math.max(0.4, Math.min(
    (size.width - (narrow || count <= 2 ? 36 : 108)) / (2 * w),
    (size.height - (narrow && count > 2 ? 94 : 36)) / h,
  ));
  const cols = Math.max(1, Math.min(count, Math.floor((size.width - 16) / (narrow ? 138 : 194))));
  const gridScale = Math.max(0.4, Math.min(226, (size.width - 32) / cols - 20) / w);

  function showPage(index: number) {
    onPage(spreads[index].id);
    onOverview(false);
  }

  function page(spread: Spread, scale: number, interactive = true) {
    const template = spreadTemplate(spread);
    if (!template) return null;
    const target = (id: string) => ({ spreadId: spread.id, slotId: id });
    return (
      <SpreadView
        spread={spread}
        template={template}
        format={format}
        scale={scale}
        sources={props.sources}
        selectedSlotId={interactive && spread.id === spreadId ? slotId : null}
        labels={labels.get(spread.id) ?? new Map()}
        shapeOf={(slot, pl) => resolveShape(slot, pl, project.settings)}
        interactive={interactive}
        cornerHandles={props.cornerHandles}
        onResize={interactive && spread.id === spreadId ? props.onResize : undefined}
        onSelectSlot={(id) => props.onSelect(target(id))}
        onDropAsset={(id, asset) => props.onDrop(target(id), asset)}
        onCropChange={(id, crop) => props.onCrop(target(id), crop)}
        onSwap={(from, slot, to) => props.onSwap({ spreadId: from, slotId: slot }, target(to))}
      />
    );
  }

  function leaf(index: number) {
    const spread = spreads[index];
    if (!spread) return <div className="jb-leaf jb-blank" aria-hidden="true" />;
    const showCard = props.sample && spread.templateId === "std-hero" &&
      (spread.id === "page-0" || spread.id === "page-3");
    return (
      <div
        key={spread.id}
        role="group"
        aria-label={`Journal page ${index + 1}`}
        className={`jb-leaf${active === index ? " spread-wrap" : ""}`}
        onClick={(e) => {
          if (!(e.target as HTMLElement).closest(".slot")) onPage(spread.id);
        }}
      >
        {page(spread, overview ? gridScale : bookScale)}
        {showCard && <Postcard last={spread.id === "page-3"} />}
      </div>
    );
  }

  return (
    <div className="journal-book" data-sample={props.sample || undefined}>
      <div className="jb-canvas" ref={canvas}>
        {overview ? (
          <div className="jb-grid" style={{ gridTemplateColumns: `repeat(${cols}, max-content)` }}>
            {spreads.map(({ id }, i) => (
              <div
                className={`jb-card${moving === id ? " moving" : ""}`}
                key={id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData(PAGE_DRAG, id);
                  setMoving(id);
                }}
                onDragEnd={() => setMoving(null)}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes(PAGE_DRAG)) e.preventDefault();
                }}
                onDrop={(e) => {
                  if (!moving || moving === id || !e.dataTransfer.types.includes(PAGE_DRAG)) return;
                  e.preventDefault();
                  onMove(moving, i);
                  setMoving(null);
                }}
              >
                {leaf(i)}
                <div className="jb-reorder">
                  <button aria-label={`Move page ${i + 1} earlier`} disabled={!i} onClick={() => onMove(id, i - 1)}>
                    <Icon name="left" />
                  </button>
                  <button onClick={() => showPage(i)}>Page {i + 1}</button>
                  <button aria-label={`Move page ${i + 1} later`} disabled={i + 1 === count} onClick={() => onMove(id, i + 1)}>
                    <Icon name="right" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : single ? (
          <div className="jb-focus">{leaf(active)}</div>
        ) : (
          <div className={`jb-facing${narrow ? " compact" : ""}`}>
            {count > 2 && <button aria-label="Previous two pages" onClick={() => showPage(left - 2)} disabled={!left}>
              <Icon name="left" />
            </button>}
            <div className="jb-cover">
              {leaf(left)}
              {leaf(left + 1)}
            </div>
            {count > 2 && <button aria-label="Next two pages" onClick={() => showPage(left + 2)} disabled={left + 2 >= count}>
              <Icon name="right" />
            </button>}
          </div>
        )}
      </div>
      <p className="jb-help" hidden={!overview && (!slotId || props.cornerHandles)}>
        {overview
          ? "Drag pages to reorder them, or use the arrows below each page."
          : focusFrame ? "Drag either edge to change the width."
          : props.onResize
              ? "Drag a side to change the width. Arrow keys move 1 mm, Shift + arrow moves 0.1 mm."
            : slotId
            ? "Drag or use the arrow keys to pan. Scroll over the photo to zoom."
            : "Drag photos to swap them, or select one to crop and edit."}
      </p>
      <div className="jb-footer">
        {!overview && !focusFrame && count > 1 && (
          <div className="jb-strip" ref={strip} aria-label="Journal pages" role="group">
            {spreads.map((s, i) => (
              <button
                key={s.id}
                className={`strip-item${active === i ? " active" : ""}`}
                aria-label={`Select page ${i + 1}`}
                aria-current={active === i ? "page" : undefined}
                onClick={() => showPage(i)}
              >
                {page(s, 34 / h, false)}
                <span className="caption">{i + 1}</span>
              </button>
            ))}
          </div>
        )}
        <div className="jb-tools">
          <button onClick={() => onOverview(!overview)}>
            <Icon name={overview ? "book" : "grid"} />
            {overview ? "Book view" : "All pages"}
          </button>
          <strong aria-live="polite">
            {overview ? `${count} page${count === 1 ? "" : "s"}`
              : single ? `${active + 1} of ${count}`
              : <>{left + 1}{left + 1 < count && `–${left + 2}`} of {count}</>}
          </strong>
          {compactBook && !focusFrame && count > 1 &&
            <button className="jb-pair" aria-label="Show facing pages" aria-pressed={paired}
              title={paired ? "Show one page" : "Show facing pages"} onClick={() => setPaired(!paired)}>
              <Icon name={paired ? "paper" : "book"} size={20} />
            </button>}
          {props.toolbar}
        </div>
      </div>
    </div>
  );
}
