import { useMemo, useState } from "react";
import type { Asset, PrintItem, Spread, Template } from "../types";
import { arrangeTrip, DEFAULT_ARRANGE } from "../lib/autoLayout";
import type { ArrangeOptions, ArrangeReport, TripPhoto } from "../lib/autoLayout";

/**
 * Arrange a trip.
 *
 * The plan is worked out as you change the options, not when you press the
 * button — so the button can say how many spreads you are about to get, and
 * you can talk yourself out of it before it happens. Nothing here is
 * irreversible either: the spreads it made are ordinary spreads, and Undo puts
 * the project back exactly as it was.
 */

const NO_PHOTOS: TripPhoto[] = [];
const MAX_CHOICES = [1, 2, 3, 4, 5, 6, 7, 8] as const;
const printCount = (n: number) => `${n} ${n === 1 ? "print" : "prints"}`;

export type TripArrangerProps = {
  assets: Asset[];
  items: PrintItem[];
  justAddedIds?: string[] | null;
  /** Distinct photos placed in this journal, independent of copies. */
  placedIds: Set<string>;
  templates: Template[];
  formatName: string;
  spreads: Spread[];
  onArrange: (report: ArrangeReport, scope: "unplaced" | "all") => void;
  onUndo: () => void;
  canUndo: boolean;
};

const photoOf = (a: Asset): TripPhoto => ({
  id: a.id,
  name: a.name,
  w_px: a.w_px,
  h_px: a.h_px,
  takenAt: a.takenAt,
  timeSource: a.timeSource,
  thumb: a.thumb,
  sharpness: a.sharpness,
  contrast: a.contrast,
});

const ORDER_NOTE: Record<ArrangeReport["ordering"], string> = {
  "capture time": "In the order they were taken, read from the photos themselves.",
  "file date":
    "In file-date order — these photos carry no capture time, so this is when the files were last written. Check the first spread reads right.",
  "file name": "Sorted by file name, with IMG_2 before IMG_10.",
  "current order": "Follows the journal, then the remaining selected photos in tray order.",
  "reverse order": "Reverses the journal and remaining selected photos together.",
};

const SCOPES = [
  { id: "added", title: "Just added", note: "Add unused photos from your latest import. Existing pages stay as they are." },
  { id: "journal", title: "This journal only", note: "Rearrange the photos already on your pages. Leave the rest of the tray alone." },
  { id: "all", title: "Entire photo collection", note: "Use the whole tray, including photos from other journals." },
] as const;

export function TripArranger(props: TripArrangerProps) {
  const [options, setOptions] = useState<ArrangeOptions>(DEFAULT_ARRANGE);
  const groups = useMemo(() => {
    const all = props.assets.map(photoOf);
    const batch = new Set(props.justAddedIds);
    const added = all.filter((p) => batch.has(p.id) && !props.placedIds.has(p.id));
    const journal = all.filter((p) => props.placedIds.has(p.id));
    return { all, added, journal };
  }, [props.assets, props.placedIds, props.justAddedIds]);

  // A fresh import or an undo starts with that batch. Once placed, don't
  // default to leftover burst shots. The shared tray always needs an opt-in.
  const [choice, setChoice] = useState<keyof typeof groups | null>(null);
  const batchStarted = props.justAddedIds?.some((id) => props.placedIds.has(id));
  const suggested = groups.added.length && !batchStarted ? "added" : groups.journal.length ? "journal" : null;
  const selection = choice ?? suggested;
  const [confirming, setConfirming] = useState(false);
  const photos = selection ? groups[selection] : NO_PHOTOS;
  const scope = selection === "added" ? "unplaced" : "all";
  const existing = useMemo(() => {
    if (scope !== "all") return undefined;
    // Keep print order, but take edits from the actual placement. PrintItem
    // includes inherited shapes that must stay responsive to global settings.
    const bySpread = new Map(props.spreads.map((s) => [s.id, s.placements]));
    return props.items.flatMap(({ fromSpread, fromSlot }) =>
      bySpread.get(fromSpread)?.filter((p) => p.slotId === fromSlot) ?? []);
  }, [scope, props.items, props.spreads]);
  const missing = groups.journal.length !== props.placedIds.size ||
    props.items.length !== props.spreads.reduce((n, spread) => n + spread.placements.length, 0);

  // Cheap enough to re-plan on every keystroke, so the button can be honest
  // about what it is going to do.
  const report = useMemo(
    () => arrangeTrip(photos, props.templates, { ...options, existing }),
    [photos, props.templates, options, existing],
  );

  const { days } = report;
  const first = photos.find((p) => p.id === report.spreads[0]?.photoIds[0]);
  const order = options.order ?? "time";

  const set = (patch: Partial<ArrangeOptions>) => {
    setOptions((o) => ({ ...o, ...patch }));
    setConfirming(false);
  };

  const replaces = scope === "all" && props.spreads.length > 0;
  const printsBefore = props.items.reduce((sum, item) => sum + item.copies, 0);
  const planned = report.spreads.flatMap((spread) => spread.placements);
  const printsAfter = planned.reduce((sum, p) => sum + p.copies, replaces ? 0 : printsBefore);
  // New additions can mask a loss if we compare only the overall totals.
  const lost = replaces ? printsBefore - planned.reduce((sum, p) =>
    sum + (props.placedIds.has(p.assetId) ? p.copies : 0), 0) : 0;
  const selectGroup = (next: keyof typeof groups | null) => {
    setChoice(next);
    setConfirming(false);
  };

  return (
    <>
      {props.assets.length === 0 ? (
        <p className="hint">
          Add a trip&rsquo;s photos above and this will put them in the order they were
          taken, break them where the days break, and choose a layout for each spread.
        </p>
      ) : (
        <>
          <div className="seg" role="group" aria-label="Photos to arrange" style={{ marginBottom: 8 }}>
            {SCOPES.map(({ id, title }) => (
              <button key={id} className={selection === id ? "active" : ""}
                aria-pressed={selection === id} disabled={!groups[id].length}
                onClick={() => selectGroup(id)}>
                {title} ({groups[id].length})
              </button>
            ))}
          </div>
          <p className="hint">
            {SCOPES.find(({ id }) => id === selection)?.note ??
              "Choose the entire collection to use every photo in the tray, or close this window and add new photos."}
          </p>
          {missing && <p className="warn" role="alert">
            Some photos or layouts are missing. Reopen the journal before arranging.
          </p>}

          <label className="field">
            Photo order
            <select value={order} onChange={(e) => set({ order: e.target.value as ArrangeOptions["order"] })}>
              <option value="time">Date taken or file date</option>
              <option value="keep">Keep my current order</option>
              <option value="name">File name</option>
              <option value="reverse">Reverse current order</option>
            </select>
          </label>

          {order === "time" ? (
            <>
              <label className="check">
                <input
                  type="checkbox"
                  checked={options.newSpreadEachDay}
                  onChange={(e) => set({ newSpreadEachDay: e.target.checked })}
                />
                New spread each day
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={options.skipDuplicates}
                  onChange={(e) => set({ skipDuplicates: e.target.checked })}
                />
                One photo per burst
              </label>
              {replaces && options.skipDuplicates && (
                <p className="hint">Every photo already on a page stays, even in a burst.</p>
              )}
            </>
          ) : (
            <p className="hint">Choose date order to split by day or keep one photo per burst.</p>
          )}

          <label className="field">
            Maximum photos per spread
            <select value={options.maxPerSpread} onChange={(e) => set({ maxPerSpread: Number(e.target.value) })}>
              {MAX_CHOICES.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>

          <div className="report">
            <div>
              <b>{photos.length}</b> photo{photos.length === 1 ? "" : "s"}
              {days > 0 && (
                <>
                  {" · "}
                  <b>{days}</b> day{days === 1 ? "" : "s"}
                </>
              )}
              {" → "}
              <b>{report.spreads.length}</b> spread
              {report.spreads.length === 1 ? "" : "s"}
            </div>
            <div>Journal total after arranging · {printCount(printsAfter)}</div>
            {report.skipped.length > 0 && (
              <div>
                <b>{report.skipped.length}</b> near-duplicate
                {report.skipped.length === 1 ? "" : "s"} skipped across{" "}
                <b>{report.bursts}</b> burst{report.bursts === 1 ? "" : "s"}
              </div>
            )}
            {report.soft.red + report.soft.amber > 0 && (
              <div className="warn">
                {report.soft.red > 0 && `${report.soft.red} will print under 200 dpi`}
                {report.soft.red > 0 && report.soft.amber > 0 && ", "}
                {report.soft.amber > 0 && `${report.soft.amber} between 200 and 300 dpi`}
                . The dots on each spread show which.
              </div>
            )}
            {report.leftOver.length > 0 && (
              <div className="warn">
                {report.leftOver.length} photo{report.leftOver.length === 1 ? "" : "s"} had
                no layout to land in — {props.formatName} has none small enough.
              </div>
            )}
          </div>

          {photos.length > 0 && <p className="hint">{ORDER_NOTE[report.ordering]}</p>}

          {options.skipDuplicates && report.skipped.length > 0 && (
            <p className="hint">
              The sharpest shot from each new burst goes on the page. The others
              stay in your tray so you can add them later.
            </p>
          )}
          {report.cannotCompare && photos.length > 1 && (
            <p className="hint warn">
              These photos have nothing to compare — either they were added before
              this could read them, or there is no detail in them to tell apart.
              Re-adding them will give it something to work with.
            </p>
          )}

          {confirming ? (
            <div className="confirm">
              <b>Replace {props.spreads.length === 1 ? "this spread" : `all ${props.spreads.length} spreads`}?</b>
              <p>
                Photos keep their rotation, straightening and chosen cut shapes.
                Crops adapt to new layouts. Undo restores your previous pages.
              </p>
              <p className={lost > 0 ? "warn" : undefined}>
                {printCount(printsBefore)} before · {printsAfter} after.
                {lost > 0
                  ? ` This would remove ${printCount(lost)} from your existing pages.`
                  : " Existing copy counts are kept."}
              </p>
              <div className="row">
                <button
                  className="grow danger"
                  disabled={missing || report.spreads.length === 0}
                  onClick={() => {
                    setConfirming(false);
                    props.onArrange(report, scope);
                  }}
                >
                  Replace and arrange
                </button>
                <button className="grow" onClick={() => setConfirming(false)}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              className="primary"
              style={{ width: "100%", marginTop: 8 }}
              disabled={missing || report.spreads.length === 0}
              onClick={() =>
                replaces ? setConfirming(true) : props.onArrange(report, scope)
              }
            >
              {report.spreads.length === 0
                ? photos.length === 0
                  ? "Choose photos to arrange"
                  : "No layout fits these photos"
                : `Arrange into ${report.spreads.length} spread${
                    report.spreads.length === 1 ? "" : "s"
                  }`}
            </button>
          )}

          {props.canUndo && (
            <button
              className="ghost"
              style={{ width: "100%", marginTop: 6 }}
              onClick={() => {
                selectGroup(null);
                props.onUndo();
              }}
            >
              Undo arrange
            </button>
          )}

          {first && photos.length > 1 && (
            <p className="hint">
              Starts with <b>{first.name}</b>. Every spread is an ordinary spread
              afterwards — change the layout, swap photos, re-crop, delete one.
            </p>
          )}
        </>
      )}
    </>
  );
}
