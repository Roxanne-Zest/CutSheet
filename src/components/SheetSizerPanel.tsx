import { useMemo, useRef, useState } from "react";
import { modules } from "../lib/deferred";
import { MeasureCanvas } from "./MeasureCanvas";
import { StickerSamples } from "./StickerSamples";
import { authoriseExport, licencePreview } from "../lib/licence";
import type { Line } from "./MeasureCanvas";
import { loadSheet, measurementFromDeclared } from "../lib/sheetSource";
import type { LoadedSheet } from "../lib/sheetSource";
import {
  dpiBand,
  effectiveDpi,
  errorPerPixel,
  mmPerPx,
  physicalSize,
  planOutput,
  printPercent,
} from "../lib/sheetSizer";
import type { OutputMode } from "../lib/sheetSizer";
import { BAND_COLOR, BAND_LABEL } from "../lib/quality";
import { round } from "../lib/units";
import { axisOf } from "../lib/edgeSnap";

/**
 * Feature B, end to end: drop a sheet in, drag a line across one sticker, say
 * what that sticker is supposed to be, download a PDF at true physical size.
 *
 * The point is that there is no iteration. You measure once and the arithmetic
 * does the rest, rather than printing, comparing by eye and adjusting.
 */

const download = (bytes: Uint8Array, name: string) => {
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
};

export function SheetSizerPanel() {
  const [sheet, setSheet] = useState<LoadedSheet | null>(null);
  const [sampleSheet, setSampleSheet] = useState(false);
  const [line, setLine] = useState<Line | null>(null);
  const [pixelDraft, setPixelDraft] = useState<string | null>(null);
  const [target, setTarget] = useState("12");
  const [mode, setMode] = useState<OutputMode>("single");
  const [ruler, setRuler] = useState(true);
  const [snap, setSnap] = useState(true);
  /** For a PDF, trust the size the file states rather than measuring it. */
  const [useDeclared, setUseDeclared] = useState(true);
  const [embeddedDpi, setEmbeddedDpi] = useState("");
  const [busy, setBusy] = useState<"opening" | "exporting" | null>(null);
  const exporting = busy === "exporting";
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const openRequest = useRef(0);

  const open = async (source?: File | Promise<File>) => {
    if (!source || exporting) return;
    const request = ++openRequest.current;
    const sample = source instanceof Promise;
    setError(null);
    setBusy("opening");
    try {
      const loaded = await loadSheet(await source);
      if (request !== openRequest.current) return;
      setSheet(loaded);
      setSampleSheet(sample);
      setLine(sample ? { a: { x: 50, y: 200 }, b: { x: 350, y: 200 } } : null);
      setPixelDraft(null);
      setEmbeddedDpi("");
      if (sample) {
        setTarget("25");
        setSnap(true);
        setRuler(true);
      }
      // A new sheet is a new question; carrying "scale to fit" over from the
      // last one would silently un-true the next output.
      setMode("single");
      // A PDF states its own size, so start by trusting it. `target` is left
      // alone — it means the feature you measured, not the sheet.
      setUseDeclared(Boolean(loaded.declared));
    } catch (e) {
      if (request !== openRequest.current) return;
      const name = sample ? "the sample sheet" : source.name;
      setError(e instanceof Error ? `Could not open ${name}: ${e.message}` : `Could not open ${name}.`);
    } finally {
      if (request === openRequest.current) setBusy(null);
    }
  };

  // Keep the drawn direction when typing. A keyboard-only measurement starts
  // horizontally in the middle of the sheet. Shift the line only to keep it in bounds.
  const axis = line ? axisOf(line.a, line.b) : { x: 1, y: 0 };
  const maxPixels = sheet
    ? Math.min(sheet.w_px / Math.abs(axis.x), sheet.h_px / Math.abs(axis.y))
    : 0;
  const distance = line ? Math.hypot(line.b.x - line.a.x, line.b.y - line.a.y) : 0;
  const invalidPixels = pixelDraft !== null &&
    !(Number(pixelDraft) >= 1 && Number(pixelDraft) <= maxPixels);
  const measured_px = invalidPixels ? 0 : pixelDraft === null ? distance : Number(pixelDraft);
  const editPixels = (value: string) => {
    setPixelDraft(value);
    const length = Number(value);
    if (!sheet || !(length >= 1 && length <= maxPixels)) return;
    const dx = axis.x * length;
    const dy = axis.y * length;
    const start = (at: number, delta: number, limit: number) =>
      Math.min(limit - Math.max(0, delta), Math.max(0, -delta, at));
    const x = start(line?.a.x ?? (sheet.w_px - dx) / 2, dx, sheet.w_px);
    const y = start(line?.a.y ?? sheet.h_px / 2, dy, sheet.h_px);
    setLine({ a: { x, y }, b: { x: x + dx, y: y + dy } });
  };
  const target_mm = Number(target);
  const usingDeclared = Boolean(sheet?.declared) && useDeclared;

  const measurement = useMemo(() => {
    if (!sheet) return null;
    if (usingDeclared && sheet.declared) {
      return measurementFromDeclared(sheet.declared, sheet.w_px);
    }
    if (measured_px < 1 || !Number.isFinite(target_mm) || target_mm <= 0) return null;
    return { measured_px, target_mm };
  }, [sheet, usingDeclared, measured_px, target_mm]);

  const scale = measurement ? mmPerPx(measurement) : 0;
  // PDF preview dimensions are rounded to pixels. A declared page size is
  // already exact in both axes, including when it is rotated to fit A4.
  const size = usingDeclared ? sheet?.declared
    : sheet && scale > 0 ? physicalSize(sheet.w_px, sheet.h_px, scale) : null;
  /**
   * Resolution only bites on raster artwork. A PDF page is embedded as vector,
   * so the preview's own pixel count says nothing about how it will print.
   */
  const raster = sheet?.source.kind === "image";
  const plan = useMemo(
    () => size ? planOutput(size.w_mm, size.h_mm, {
      mode, target_mm: usingDeclared ? undefined : target_mm,
    }) : null,
    [size, mode, target_mm, usingDeclared],
  );
  const scaled = plan?.mode === "fit";
  const cropped = plan?.mode === "single" && plan.warnings.length > 0;
  const outputScale = scale * (plan?.scale ?? 1);
  const dpi = raster && outputScale > 0 ? effectiveDpi(outputScale) : 0;
  const band = dpiBand(dpi);

  const embedded = Number(embeddedDpi);
  const percent =
    scale > 0 && Number.isFinite(embedded) && embedded > 0
      ? printPercent(embedded, outputScale)
      : null;

  const generate = async () => {
    if (busy || !sheet || !plan || !measurement) return;
    setBusy("exporting");
    setError(null);
    try {
      if (!sampleSheet && licencePreview() && !(await authoriseExport())) return;
      const { generateSizerPdf } = await modules.sizerPdf().catch(() => {
        throw new Error("Could not load the PDF tools. Check your connection and try again.");
      });
      const bytes = await generateSizerPdf({
        source: sheet.source,
        plan,
        name: sheet.name.replace(/\.[^.]+$/, ""),
        ruler,
        measurement: usingDeclared ? undefined : measurement,
        dpi: raster ? dpi : undefined,
      });
      const suffix = scaled ? "scaled-to-fit" : cropped ? "cropped" : "true-size";
      download(bytes, `${sheet.name.replace(/[^\w-]+/g, "-")}-${suffix}.pdf`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not build the PDF.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <main className="stage sizer-stage" inert={exporting}>
        {!sheet ? (
          <div
            className={`dropzone big${over ? " over" : ""}`}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileRef.current?.click();
              }
            }}
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              void open(e.dataTransfer.files[0]);
            }}
          >
            <h3>Drop a sticker sheet in</h3>
            <p>
              Drop or choose a PNG, JPEG or PDF. Set the width of one sticker
              to size the whole sheet for your punch.
            </p>
            <p className="hint">A PDF already carries real units, so it usually needs no measuring at all.</p>
          </div>
        ) : (
          <MeasureCanvas
            bitmap={sheet.bitmap}
            w_px={sheet.w_px}
            h_px={sheet.h_px}
            line={line}
            onChange={(next) => {
              setPixelDraft(null);
              setLine(next);
            }}
            snap={snap}
          />
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*,application/pdf,.pdf"
          style={{ display: "none" }}
          onChange={(e) => {
            void open(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </main>

      <aside className="rail right">
        <section data-tour="sizer-sheet" inert={exporting}>
          <h2>Sheet</h2>
          {busy === "opening" && <p role="status">Opening sheet…</p>}
          {sheet ? (
            <>
              <div className="report">
                <div>{sheet.name}</div>
                <div>
                  <b>{sheet.w_px}</b> x <b>{sheet.h_px}</b> px
                  {sheet.pages && sheet.pages > 1 ? ` · page 1 of ${sheet.pages}` : ""}
                </div>
                {sheet.declared && (
                  <div>
                    Declares <b>{round(sheet.declared.w_mm, 1)}</b> x{" "}
                    <b>{round(sheet.declared.h_mm, 1)}</b> mm, from {sheet.declared.from}.
                  </div>
                )}
              </div>
              <button
                className="ghost"
                style={{ width: "100%", marginBlock: 8 }}
                onClick={() => fileRef.current?.click()}
              >
                Open a different sheet
              </button>
              {sampleSheet && <StickerSamples sheet sheetLabel="Restore sample" onTry={open} />}
            </>
          ) : (
            <>
              <StickerSamples sheet onTry={open} />
              <p className="hint">Start with the sun already measured. Pick a punch size to see how the sheet changes.</p>
              {error && <p className="hint warn" role="alert">{error}</p>}
            </>
          )}
        </section>

        {sheet && (
          <>
            <section data-tour="sizer-measure" inert={exporting}>
              <h2>Measure</h2>

              {sheet.declared && (
                <>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={useDeclared}
                      onChange={(e) => setUseDeclared(e.target.checked)}
                    />
                    Trust the size this PDF declares
                  </label>
                  <p className="hint">
                    A PDF carries real units, so usually there is nothing to measure. Turn
                    this off if the export declares a nominal size rather than a real one —
                    then measure it like any other sheet.
                  </p>
                </>
              )}

              <fieldset className="plain" disabled={usingDeclared}>
                <p className="hint">
                  Drag across one sticker or enter its width in pixels. Use the
                  widest sticker you know the real size of to reduce measurement error.
                </p>

                <div className="field">
                  <span>Distance in pixels</span>
                  <div className="row">
                    <input
                      type="number"
                      step="any"
                      min="1"
                      max={maxPixels}
                      value={pixelDraft ?? (line ? round(distance, 2) : "")}
                      onChange={(e) => editPixels(e.target.value)}
                      aria-label="Distance in pixels"
                      aria-invalid={invalidPixels}
                    />
                    <span className="unit">px</span>
                  </div>
                  {invalidPixels && (
                    <p role="alert" className="hint warn">
                      Enter 1 to {Math.floor(maxPixels)} px along this line.
                    </p>
                  )}
                </div>
                <div className="field">
                  <span>That distance is</span>
                  <div className="row">
                    <input
                      type="number"
                      step="0.1"
                      min="0.1"
                      value={target}
                      onChange={(e) => setTarget(e.target.value)}
                      aria-label="Real size of the measured feature, in millimetres"
                    />
                    <span className="unit">mm</span>
                  </div>
                </div>

                <div className="seg" role="group" aria-label="Sticker width presets">
                  {[12, 19, 25].map((mm) => (
                    <button key={mm} className={target_mm === mm ? "active" : ""}
                      aria-pressed={target_mm === mm} onClick={() => setTarget(String(mm))}>
                      {mm} mm
                    </button>
                  ))}
                </div>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={snap}
                    onChange={(e) => setSnap(e.target.checked)}
                  />
                  Snap to the edge when I let go
                </label>
              </fieldset>

              {!usingDeclared && line && measured_px >= 1 && (
                <div className="report">
                  <div>
                    measured <b>{Math.round(measured_px)}</b> px →{" "}
                    <b>{round(target_mm, 2)}</b> mm
                  </div>
                  <div>
                    one pixel out ={" "}
                    <b>{round(errorPerPixel(measured_px) * 100, 2)}%</b> across the whole
                    sheet
                  </div>
                </div>
              )}
            </section>

            <section>
              <h2>Result</h2>
              {size && plan ? (
                <>
                  <div className="report">
                    <div>
                      {cropped ? "Full artwork" : "Sheet prints at"} <b>{round(plan.w_mm, 1)}</b> x{" "}
                      <b>{round(plan.h_mm, 1)}</b> mm
                    </div>
                    {scaled && !usingDeclared && (
                      <div>Sticker prints at <b>{round(target_mm * plan.scale, 2)} mm</b> instead of {round(target_mm, 2)} mm</div>
                    )}
                    {cropped && <div className="warn">Only the centre will print. Use Tile to keep every sticker.</div>}
                    {plan.rotated && <div>Turned 90° to fit A4</div>}
                    {raster ? (
                      <div>
                        <b>{Math.round(dpi)}</b> dpi effective
                      </div>
                    ) : (
                      <div>Vector — the PDF page is embedded, not resampled</div>
                    )}
                    {percent !== null && raster && (
                      <div>
                        Or print from Preview at <b>{round(percent, 1)}%</b>
                      </div>
                    )}
                  </div>

                  {raster && (
                    <div className="quality" style={{ marginTop: 8 }}>
                      <div className="band">
                        <i style={{ background: BAND_COLOR[band] }} />
                        {BAND_LABEL[band]}
                      </div>
                    </div>
                  )}

                  <div className="field" style={{ marginTop: 10 }}>
                    <span>
                      <span>If it does not fit A4</span>
                      <span>
                        {plan.sheets} sheet{plan.sheets === 1 ? "" : "s"}
                      </span>
                    </span>
                    <div className="seg">
                      {(["single", "tile", "fit"] as const).map((m) => (
                        <button
                          key={m}
                          disabled={exporting}
                          className={mode === m ? (m === "fit" ? "active warn" : "active") : ""}
                          onClick={() => setMode(m)}
                          title={
                            m === "single"
                              ? "One sheet at true size"
                              : m === "tile"
                                ? `Tile across sheets with ${plan.overlap_mm} mm overlap, everything still true size`
                                : "Shrink to fit one sheet — the stickers will no longer be the size you measured"
                          }
                        >
                          {m === "single" ? "One sheet" : m === "tile" ? "Tile" : "Scale to fit"}
                        </button>
                      ))}
                    </div>
                  </div>

                  {plan.warnings.map((w) => (
                    <p key={w} className={`hint${plan.mode === "fit" ? " warn" : ""}`}>
                      {w}
                    </p>
                  ))}

                  <label className="check">
                    <input
                      type="checkbox"
                      disabled={exporting}
                      checked={ruler}
                      onChange={(e) => setRuler(e.target.checked)}
                    />
                    Print a 100 mm rule on each sheet
                  </label>

                  {raster && (
                    <div className="field">
                      <span>
                        <span>File says it is (optional)</span>
                        <span>dpi</span>
                      </span>
                      <input
                        type="number"
                        disabled={exporting}
                        value={embeddedDpi}
                        placeholder="e.g. 300"
                        onChange={(e) => setEmbeddedDpi(e.target.value)}
                        aria-label="Embedded dpi, if you know it"
                      />
                      <p className="hint">
                        Only needed if you would rather print from Preview or Photos than
                        from the PDF.
                      </p>
                    </div>
                  )}

                  <button
                    className="primary"
                    style={{ width: "100%" }}
                    disabled={busy !== null}
                    aria-live="polite"
                    onClick={() => void generate()}
                  >
                    {exporting ? "Building PDF…" : scaled ? "Download scaled PDF"
                      : cropped ? "Download cropped centre" : "Download PDF at true size"}
                  </button>
                </>
              ) : (
                <p className="hint">
                  Drag a line across one sticker and say how wide it should be. The rest is
                  arithmetic.
                </p>
              )}
              {error && <p className="hint warn" role="alert">{error}</p>}
            </section>

            <section>
              <h2>Then</h2>
              <p className="hint">
                Print at 100% / Actual Size with fit-to-page off, measure the 100 mm rule
                to confirm your printer behaved, and punch. Print the circle 0.5 mm larger
                than your punch — the reference card explains why.
              </p>
            </section>
          </>
        )}
      </aside>
    </>
  );
}
