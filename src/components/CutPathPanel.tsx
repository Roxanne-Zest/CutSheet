import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_CUTPATH, KEEP_BORDER, PHOTO_BORDER_MM } from "../lib/cutpath/types";
import type { CutPathSettings, Mask, Poly } from "../lib/cutpath/types";
import { rasterisePolys, compositeArtwork } from "../lib/cutpath/composite";
import type { Rgb } from "../lib/cutpath/composite";
import { boundsOf } from "../lib/cutpath/trace";
import { offsetPolys } from "../lib/cutpath/offset";
import {
  cricutInset,
  cricutPrintPolys,
  toCricutSvg,
  toPdf,
  toSvg,
} from "../lib/cutpath/exportPath";
import { suggestStickerTolerance } from "../lib/cutpath/mask";
import { MM_PER_INCH } from "../lib/units";
import type { CutPathRequest, CutPathResponse } from "../workers/cutpath.worker";
import { StickerSamples } from "./StickerSamples";

/**
 * Cut Path Builder.
 *
 * Controls in pipeline order, and both canvases update on every one of them.
 * The mask overlay is the important one to watch: it is where the flood fill
 * eating a white cloud shows up, and seeing it is most of the fix.
 *
 * The first control is which question to ask of the image at all — is the
 * background a flat colour to flood, or is this ink on paper? They fail in
 * opposite directions, so it is a choice rather than a tuning knob.
 */

/**
 * The pipeline runs on a downscaled copy. At 1400 px across a 48 mm sticker
 * that is 0.034 mm a pixel, an order finer than the 0.15 mm simplify tolerance,
 * so the path is identical and the sliders stay live on a 12 MP input. The
 * export still composites at full resolution.
 */
const WORK_MAX_PX = 1400;
const DEBOUNCE_MS = 120;
/** Cricut regenerates its contours from the alpha boundary, at this resolution. */
const EXPORT_DPI = 300;

type Loaded = {
  name: string;
  sample?: boolean;
  full: { data: Uint8ClampedArray; w: number; h: number };
  work: { data: Uint8ClampedArray; w: number; h: number };
  bitmap: ImageBitmap;
};

const readImage = async (file: File): Promise<Loaded> => {
  const bitmap = await createImageBitmap(file);
  const draw = (w: number, h: number) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Could not get a 2D canvas context");
    ctx.drawImage(bitmap, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h);
  };

  const full = draw(bitmap.width, bitmap.height);
  const k = Math.min(1, WORK_MAX_PX / Math.max(bitmap.width, bitmap.height));
  const work =
    k === 1
      ? full
      : draw(Math.max(1, Math.round(bitmap.width * k)), Math.max(1, Math.round(bitmap.height * k)));

  return {
    name: file.name,
    full: { data: full.data, w: full.width, h: full.height },
    work: { data: work.data, w: work.width, h: work.height },
    bitmap,
  };
};

/** "52.3 × 40.1 mm (2.06 × 1.58 in)" — Design Space shows one or the other. */
const fmtSize = (w_mm: number, h_mm: number): string => {
  const mm = (v: number) => (Math.round(v * 10) / 10).toFixed(1);
  const inch = (v: number) => (v / MM_PER_INCH).toFixed(3);
  return `${mm(w_mm)} × ${mm(h_mm)} mm (${inch(w_mm)} × ${inch(h_mm)} in)`;
};

const download = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
};

const Slider = ({
  label,
  value,
  min,
  max,
  step,
  unit,
  hint,
  onChange,
  disabled,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  hint?: string;
  onChange: (v: number) => void;
  disabled?: boolean;
}) => (
  <div className="field">
    <span>
      <span>{label}</span>
      <span>
        {value}
        {unit}
      </span>
    </span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(Number(e.target.value))}
      aria-label={label}
    />
    {hint && <p className="hint">{hint}</p>}
  </div>
);

export function CutPathPanel() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [s, setS] = useState<CutPathSettings>({ ...DEFAULT_CUTPATH });
  const [result, setResult] = useState<CutPathResponse | null>(null);
  const [borderColour, setBorderColour] = useState("#ffffff");
  const [showMask, setShowMask] = useState(true);
  const [showCut, setShowCut] = useState(true);
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  /**
   * What is in the width box while it is being typed in.
   *
   * The committed setting cannot hold "" or "21" on the way to "210", and a
   * box driven straight from it rewrites the field mid-keystroke: clear it and
   * `Number("")` is 0, which falls back to 1, and the 1 you are then trying to
   * delete reappears the instant you delete it. So the text lives here until
   * it parses, and the setting only moves when it does.
   */
  const [widthDraft, setWidthDraft] = useState<string | null>(null);
  /**
   * Displayed width of the result canvas.
   *
   * The cut path's line width is derived from it, so a window resize has to
   * redraw or the line keeps the thickness the old layout needed.
   */
  const [paneWidth, setPaneWidth] = useState(0);

  const workerRef = useRef<Worker | null>(null);
  const requestId = useRef(0);
  const openRequest = useRef(0);
  const fileRef = useRef<HTMLInputElement | null>(null);
  /** Has the user typed a width for this image, or is it still the default? */
  const widthTouched = useRef(false);
  const sourceRef = useRef<HTMLCanvasElement | null>(null);
  const resultRef = useRef<HTMLCanvasElement | null>(null);

  // ---- worker
  useEffect(() => {
    const w = new Worker(new URL("../workers/cutpath.worker.ts", import.meta.url), {
      type: "module",
    });
    w.onmessage = (e: MessageEvent<CutPathResponse>) => {
      // Ignore anything but the newest request, or a slow early run can land
      // after a fast later one and put the preview back.
      if (e.data.id !== requestId.current) return;
      setResult(e.data);
      setBusy(false);
    };
    w.onerror = (e) => {
      setError(e.message || "The trace failed.");
      setResult(null);
      setBusy(false);
    };
    workerRef.current = w;
    return () => w.terminate();
  }, []);

  // Invalidate the previous trace before paint, including the debounce window.
  // Keep the old controls mounted so dragging a slider never loses focus.
  useLayoutEffect(() => {
    if (!loaded) return;
    const id = ++requestId.current;
    setBusy(true);
    setError(null);
    const timer = window.setTimeout(() => {
      const w = workerRef.current;
      if (!w) return;
      const pixels = new Uint8ClampedArray(loaded.work.data).buffer;
      const req: CutPathRequest = {
        id,
        width: loaded.work.w,
        height: loaded.work.h,
        pixels,
        settings: s,
      };
      w.postMessage(req, [pixels]);
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [loaded, s]);

  const open = async (source?: File | Promise<File>) => {
    if (!source || exporting) return;
    const request = ++openRequest.current;
    const sample = source instanceof Promise;
    setError(null);
    setOpening(true);
    try {
      const img = await readImage(await source);
      if (request !== openRequest.current) return;
      widthTouched.current = false;
      setWidthDraft(null);
      // Sample artwork fills 30 mm of a 40 mm image. Start with an editable
      // border, but preserve changes when comparing the two samples.
      if (sample) {
        if (!loaded?.sample) setS({ ...DEFAULT_CUTPATH, width_mm: 40 });
      } else {
        setS((prev) => ({ ...prev, target: "auto", width_mm: DEFAULT_CUTPATH.width_mm }));
        setShowCut(true);
      }
      setLoaded({ ...img, sample });
      setResult(null);
    } catch (e) {
      if (request !== openRequest.current) return;
      const name = sample ? "the sample sticker" : source.name;
      setError(e instanceof Error ? `Could not open ${name}: ${e.message}` : `Could not open ${name}.`);
    } finally {
      if (request === openRequest.current) setOpening(false);
    }
  };

  // A sheet of several stickers is not 48 mm wide. Until a width is typed, a
  // sheet is sized to fill what Cricut will Print Then Cut on A4 — 183 mm by
  // 270 mm, either way up — so the first preview is already at a usable scale.
  useLayoutEffect(() => {
    if (!loaded || !result || busy || widthTouched.current) return;
    if (result.stats.stickers < 2 || s.width_mm !== DEFAULT_CUTPATH.width_mm) return;
    const aspect = loaded.work.w / loaded.work.h;
    const width = aspect >= 1 ? Math.min(265, 180 * aspect) : Math.min(180, 265 * aspect);
    widthTouched.current = true;
    setS((prev) => ({ ...prev, width_mm: Math.round(width) }));
  }, [loaded, result, s.width_mm, busy]);

  const maskOf = useCallback(
    (bits: ArrayBuffer, w: number, h: number): Mask => ({
      data: new Uint8Array(bits),
      w,
      h,
    }),
    [],
  );

  // ---- left canvas: artwork with the magenta mask overlay
  useEffect(() => {
    const canvas = sourceRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !loaded) return;
    canvas.width = loaded.work.w;
    canvas.height = loaded.work.h;
    const base = new ImageData(loaded.work.w, loaded.work.h);
    base.data.set(loaded.work.data);
    ctx.putImageData(base, 0, 0);

    if (!result || !showMask) return;
    const mask = maskOf(result.maskBits.slice(0), result.maskW, result.maskH);
    const overlay = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < mask.data.length; i++) {
      if (!mask.data[i]) continue;
      const o = i * 4;
      overlay.data[o] = overlay.data[o] * 0.6 + 255 * 0.4;
      overlay.data[o + 1] = overlay.data[o + 1] * 0.6;
      overlay.data[o + 2] = overlay.data[o + 2] * 0.6 + 255 * 0.4;
    }
    ctx.putImageData(overlay, 0, 0);
  }, [loaded, result, showMask, maskOf]);

  const rgb = useMemo((): Rgb => {
    const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(borderColour);
    return m
      ? { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16) }
      : { r: 255, g: 255, b: 255 };
  }, [borderColour]);

  /** Composite at any resolution, from the polygons rather than from a bitmap. */
  const composite = useCallback(
    (
      src: { data: Uint8ClampedArray; w: number; h: number },
      polys: Poly[],
      artwork: Poly[],
      /** Where the image turns transparent, if not at the cut path itself. */
      clip?: Poly[],
    ): ImageData => {
      const pxPerMm = s.width_mm > 0 ? src.w / s.width_mm : 1;
      const artMask = rasterisePolys(artwork, src.w, src.h, pxPerMm);
      const cutMask = rasterisePolys(clip ?? polys, src.w, src.h, pxPerMm);
      // Only the border ring is repainted. Anything deeper inside the cut than
      // the border is the sticker's own interior and keeps its pixels, even
      // where the artwork mask missed it — a white horse on a white border.
      const border = result?.stats.target === "artwork" ? result.stats.border_mm : 0;
      if (border > 0) {
        const inner = rasterisePolys(offsetPolys(polys, -border * 1.15), src.w, src.h, pxPerMm);
        for (let i = 0; i < artMask.data.length; i++) {
          if (!inner.data[i] || artMask.data[i]) continue;
          // Except what is the colour of a shadow: a painted rim caught inside
          // the new border is exactly what is being thrown away.
          const o = i * 4;
          const lo = Math.min(src.data[o], src.data[o + 1], src.data[o + 2]);
          const hi = Math.max(src.data[o], src.data[o + 1], src.data[o + 2]);
          if (!(lo > 170 && hi - lo < 28)) artMask.data[i] = 1;
        }
      }
      const pixels = compositeArtwork(src.data, artMask, cutMask, rgb);
      const out = new ImageData(src.w, src.h);
      out.data.set(pixels);
      return out;
    },
    [s.width_mm, rgb, result],
  );

  useEffect(() => {
    const canvas = resultRef.current;
    if (!canvas) return;
    const ro = new ResizeObserver(([entry]) => {
      setPaneWidth(entry.contentRect.width);
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [loaded]);

  // ---- right canvas: the regenerated artwork plus the proposed path
  useEffect(() => {
    const canvas = resultRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !loaded || !result) return;
    canvas.width = loaded.work.w;
    canvas.height = loaded.work.h;

    // A checkerboard, so transparent reads as transparent and not as white.
    ctx.fillStyle = "#20242b";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#262b33";
    for (let y = 0; y < canvas.height; y += 12) {
      for (let x = 0; x < canvas.width; x += 12) {
        if (((x / 12) & 1) === ((y / 12) & 1)) ctx.fillRect(x, y, 12, 12);
      }
    }

    const composed = composite(loaded.work, result.polys, result.artwork);
    const tmp = document.createElement("canvas");
    tmp.width = canvas.width;
    tmp.height = canvas.height;
    tmp.getContext("2d")?.putImageData(composed, 0, 0);
    ctx.drawImage(tmp, 0, 0);
    if (!showCut) return;

    // The cut path itself.
    //
    // Width is in canvas pixels, but the canvas is scaled to fit the pane — a
    // sheet worked at 1400 px shown in half that draws a 1 px line at half a
    // screen pixel, which antialiasing turns into almost nothing. So the line
    // is sized against the displayed width and stays the same on screen
    // whatever the artwork's resolution.
    const pxPerMm = s.width_mm > 0 ? loaded.work.w / s.width_mm : 1;
    const shown = canvas.clientWidth || canvas.width;
    const scale = canvas.width / shown;

    // Drawn twice. The path runs exactly along the edge between the white
    // sticker and the dark ground, so a single colour is half-lost whichever
    // one it is; a dark casing under the cyan reads against both.
    const strokeAll = (colour: string, cssWidth: number) => {
      ctx.strokeStyle = colour;
      ctx.lineWidth = cssWidth * scale;
      for (const poly of result.polys) {
        for (const ring of [poly.outer, ...poly.holes]) {
          if (ring.length < 3) continue;
          ctx.beginPath();
          ctx.moveTo(ring[0].x * pxPerMm, ring[0].y * pxPerMm);
          for (let i = 1; i < ring.length; i++) {
            ctx.lineTo(ring[i].x * pxPerMm, ring[i].y * pxPerMm);
          }
          ctx.closePath();
          ctx.stroke();
        }
      }
    };
    ctx.lineJoin = "round";
    strokeAll("#0b1020", 3);
    strokeAll("#39d7e8", 1.5);
  }, [loaded, result, composite, s.width_mm, paneWidth, showCut]);

  /**
   * Full-resolution artwork as a PNG, cut to an outline — the cut path unless
   * told otherwise. The Cricut pair passes the inset outline instead.
   */
  const renderPng = useCallback(async (
    outline?: Poly[],
  ): Promise<{ blob: Blob; w_mm: number; h_mm: number } | null> => {
    if (!loaded || !result) return null;
    const edge = outline ?? result.polys;
    const b = boundsOf(edge);

    // Resolution is fixed in pixels-per-millimetre, once, and everything else
    // is derived from it. Deriving a scale from the path bounds and then a
    // second one from the image width lands a "300 dpi" export at 293 dpi.
    // Never below the source's own resolution, so a big file is not thrown away.
    const pxPerMm = Math.max(EXPORT_DPI / MM_PER_INCH, loaded.full.w / s.width_mm);
    const w = Math.max(1, Math.round(s.width_mm * pxPerMm));
    const h = Math.max(1, Math.round((loaded.full.h / loaded.full.w) * w));

    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(loaded.bitmap, 0, 0, w, h);
    const src = { data: ctx.getImageData(0, 0, w, h).data, w, h };
    ctx.putImageData(composite(src, result.polys, result.artwork, edge), 0, 0);

    // Trim to the path's own bounds, so the file is the sticker and nothing else.
    const out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(b.w * pxPerMm));
    out.height = Math.max(1, Math.round(b.h * pxPerMm));
    out
      .getContext("2d")
      ?.drawImage(c, -b.x * pxPerMm, -b.y * pxPerMm);

    const blob = await new Promise<Blob | null>((r) => out.toBlob(r, "image/png"));
    return blob ? { blob, w_mm: b.w, h_mm: b.h } : null;
  }, [loaded, result, composite, s.width_mm]);

  const stem = (loaded?.name ?? "cut-path").replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "-");

  /** The curves, moved so the path's own top-left is the origin. */
  const shiftedCurves = useCallback(() => {
    if (!result) return [];
    const b = boundsOf(result.polys);
    const mv = (p: { x: number; y: number }) => ({ x: p.x - b.x, y: p.y - b.y });
    const ring = (r: (typeof result.curves)[number]["outer"]) =>
      r.map((c) => ({ p0: mv(c.p0), c1: mv(c.c1), c2: mv(c.c2), p1: mv(c.p1) }));
    return result.curves.map((p) => ({ outer: ring(p.outer), holes: p.holes.map(ring) }));
  }, [result]);

  const exportCricutSvg = () => {
    if (!result) return;
    const b = boundsOf(result.polys);
    const svg = toCricutSvg({ polys: [], curves: shiftedCurves(), w_mm: b.w, h_mm: b.h, name: stem });
    download(new Blob([svg], { type: "image/svg+xml" }), `${stem}-cricut-cut.svg`);
  };

  const shifted = useCallback((): Poly[] => {
    if (!result) return [];
    const b = boundsOf(result.polys);
    const move = (r: Poly["outer"]) => r.map((p) => ({ x: p.x - b.x, y: p.y - b.y }));
    return result.polys.map((p) => ({ outer: move(p.outer), holes: p.holes.map(move) }));
  }, [result]);


  const exportSvg = async () => {
    const png = await renderPng();
    if (!png) return;
    const dataUri = await new Promise<string>((res, reject) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result));
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(png.blob);
    });
    const svg = toSvg({
      polys: shifted(),
      curves: shiftedCurves(),
      w_mm: png.w_mm,
      h_mm: png.h_mm,
      name: stem,
      artworkDataUri: dataUri,
    });
    download(new Blob([svg], { type: "image/svg+xml" }), `${stem}-cut.svg`);
  };

  const exportPdf = async (registrationMarks: boolean) => {
    const png = await renderPng();
    if (!png) return;
    const bytes = await toPdf({
      polys: shifted(),
      w_mm: png.w_mm,
      h_mm: png.h_mm,
      name: stem,
      registrationMarks,
      artworkPng: new Uint8Array(await png.blob.arrayBuffer()),
    });
    download(new Blob([bytes as BlobPart], { type: "application/pdf" }), `${stem}-cut${registrationMarks ? "-silhouette" : ""}.pdf`);
  };

  /**
   * The Cricut pair: the print image pulled in by the inset, and the cut line
   * as a vector shape. Sizes are shown in the panel so they can be checked in
   * Design Space — it keeps the SVG's size, but a PNG's is worth confirming.
   *
   * The inset follows the border the path was actually built with: on "Keep
   * its border" there is no added band to hide it in, so it is zero.
   */
  const cricut = useMemo(() => {
    if (!result || result.polys.length === 0) return null;
    const built = result.stats.target === "artwork" ? result.stats.border_mm : 0;
    const inset_mm = cricutInset(built);
    const printPolys = cricutPrintPolys(result.polys, inset_mm);
    if (printPolys.length === 0) return null;
    return { inset_mm, printPolys, cut: boundsOf(result.polys), print: boundsOf(printPolys) };
  }, [result]);

  const exportCricut = async () => {
    if (!cricut) return;
    const png = await renderPng(cricut.printPolys);
    if (!png) return;
    download(png.blob, `${stem}-cricut-print.png`);
    const svg = toCricutSvg({
      polys: [],
      curves: shiftedCurves(),
      w_mm: cricut.cut.w,
      h_mm: cricut.cut.h,
      name: stem,
      fill: borderColour,
    });
    download(new Blob([svg], { type: "image/svg+xml" }), `${stem}-cricut-cut.svg`);
  };

  const exportPng = async () => {
    const png = await renderPng();
    if (png) download(png.blob, `${stem}-cut.png`);
  };

  const patch = (p: Partial<CutPathSettings>) => setS((prev) => ({ ...prev, ...p }));
  const ready = !busy && !opening && !exporting && !!result?.polys.length;
  const exportCurrent = async (generate: () => void | Promise<void>) => {
    if (!ready) return;
    setError(null);
    setExporting(true);
    try {
      await generate();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t create the export. Please try again.");
    } finally {
      setExporting(false);
    }
  };
  // Only one of the two mask controls is ever doing anything: a file with real
  // transparency is thresholded on alpha, everything else is flood filled. The
  // idle one is greyed out rather than left to look broken.
  const usingAlpha = result?.stats.source === "alpha";
  /** What the cut is following: the setting, or what Auto made of it. */
  const target = s.target === "auto" ? (result?.stats.target ?? "sticker") : s.target;
  /** The numbers Auto arrived at, so touching a slider starts from them. */
  const pinned = (): Partial<CutPathSettings> =>
    s.target === "auto" && result
      ? {
          target: result.stats.target,
          border_mm: result.stats.border_mm,
          backgroundTolerance: result.stats.backgroundTolerance,
          borderAuto: false,
        }
      : {};
  const shownBorder = s.target === "auto" && result ? result.stats.border_mm : s.border_mm;
  const shownTolerance =
    s.target === "auto" && result ? result.stats.backgroundTolerance : s.backgroundTolerance;

  return (
    <>
      <main className="stage cutpath-stage">
        {!loaded ? (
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
            <h3>Drop a sticker in</h3>
            <p>
              Drop or choose an image. Keep a clean edge or rebuild a wobbly
              border, then preview the cut line before you export.
            </p>
          </div>
        ) : (
          <div className="cutpath-pair">
            <figure>
              <canvas ref={sourceRef} />
              <figcaption>
                Artwork{showMask ? " · magenta is what will be traced" : ""}
              </figcaption>
            </figure>
            <figure>
              <canvas ref={resultRef} style={{ opacity: busy || opening || !result ? 0.35 : 1 }} />
              <figcaption>{busy || opening ? "Updating preview…" : !result ? "No preview" :
                showCut ? "Result · cyan is the cut path" : "Result · cut line hidden"}</figcaption>
            </figure>
          </div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          style={{ display: "none" }}
          onChange={(e) => void open(e.target.files?.[0])}
        />
        {loaded && (
          <p className="readout" role="status">
            {opening ? "Opening artwork · working…" : busy ? "Tracing…" : result
              ? `${result.stats.stickers} sticker${result.stats.stickers === 1 ? "" : "s"} found · ${result.stats.nodes} nodes · ${result.stats.w_mm.toFixed(1)} × ${result.stats.h_mm.toFixed(1)} mm${
                  // The gap against what the border needs. Shown as a pair
                  // because neither number means anything alone, and together
                  // they are the whole of why a sheet welds into one path.
                  Number.isFinite(result.stats.gap_mm)
                    ? ` · cuts ${result.stats.gap_mm.toFixed(1)} mm apart`
                    : ""
                } · ${result.ms} ms`
              : "Couldn’t trace the artwork."}
          </p>
        )}
      </main>

      <aside className="rail right" inert={exporting}>
        <section data-tour="cutpath-artwork">
          <h2>Artwork</h2>
          {(!loaded || loaded.sample) && <StickerSamples onTry={open} />}
          {loaded ? (
            <>
              <div className="report">
                <div>{loaded.name}</div>
                <div>
                  <b>{loaded.full.w}</b> x <b>{loaded.full.h}</b> px
                  {loaded.work.w !== loaded.full.w && (
                    <> · previewing at {loaded.work.w} px</>
                  )}
                </div>
              </div>
              <button
                className="ghost"
                style={{ width: "100%", marginTop: 8 }}
                onClick={() => fileRef.current?.click()}
              >
                Open a different sticker
              </button>
            </>
          ) : (
            <>
              <p className="hint">Try a border on a sample sticker. Switch designs to compare the same settings.</p>
              {error && <p className="hint warn" role="alert">{error}</p>}
            </>
          )}
        </section>

        {loaded && (
          <>
            <section data-tour="cutpath-width">
              <h2>Image size</h2>
              <div className="field">
                <span>
                  <span>Whole image width</span>
                  <span>mm</span>
                </span>
                <input
                  type="number"
                  min="1"
                  step="0.5"
                  value={widthDraft ?? String(s.width_mm)}
                  onChange={(e) => {
                    const text = e.target.value;
                    setWidthDraft(text);
                    widthTouched.current = true;
                    // Half-typed values are left on screen but not acted on.
                    // Anything positive commits immediately, so the preview
                    // still tracks the number as it is typed.
                    const n = Number(text);
                    if (text.trim() !== "" && Number.isFinite(n) && n > 0) {
                      patch({ width_mm: n });
                    }
                  }}
                  onBlur={() => setWidthDraft(null)}
                  aria-label="Whole image width in millimetres"
                />
              </div>
              <p className="hint">
                Enter the width of the whole image, including any blank space.
                The readout under the preview shows the size of the cut.
              </p>
              <label className="check">
                <input type="checkbox" checked={showCut} onChange={(e) => setShowCut(e.target.checked)} />
                Show cut line in preview
              </label>
            </section>

            <section>
              <h2>Trace</h2>
              <div className="field">
                <span>
                  <span>What to cut round</span>
                </span>
                <div className="seg">
                  <button
                    className={s.target === "auto" ? "active" : ""}
                    onClick={() => patch({ target: "auto" })}
                  >
                    Auto
                  </button>
                  <button
                    className={s.target === "sticker" ? "active" : ""}
                    onClick={() =>
                      patch({
                        ...KEEP_BORDER,
                        ...(loaded && !usingAlpha
                          ? {
                              backgroundTolerance: Math.min(
                                0.03,
                                suggestStickerTolerance(loaded.work),
                              ),
                            }
                          : {}),
                      })
                    }
                  >
                    Keep its border
                  </button>
                  <button
                    className={s.target === "artwork" ? "active" : ""}
                    onClick={() =>
                      patch({
                        target: "artwork",
                        // Carry on from the border Auto measured, if it did.
                        border_mm:
                          result?.stats.target === "artwork"
                            ? result.stats.border_mm
                            : DEFAULT_CUTPATH.border_mm,
                        bladeRadius_mm: KEEP_BORDER.bladeRadius_mm,
                        backgroundTolerance:
                          result?.stats.target === "artwork"
                            ? result.stats.backgroundTolerance
                            : 0.1,
                      })
                    }
                  >
                    Rebuild the border
                  </button>
                </div>
                <p className="hint">
                  {s.target === "auto" && result
                    ? target === "sticker"
                      ? "Auto is keeping the border each sticker already has: its edge is clean enough to follow."
                      : `Auto is rebuilding the border at ${result.stats.border_mm} mm, measured from the painted one: the painted edges run into each other and cannot be followed.`
                    : target === "sticker"
                      ? "Cuts on the outer edge of the border the sticker already has. Magenta should cover each whole sticker, border included."
                      : "Throws the painted border away, finds the artwork inside it and builds a new even border round that."}
                </p>
              </div>
              {!usingAlpha && target === "artwork" && (
                <div className="field">
                  <span>
                    <span>How to find the artwork</span>
                  </span>
                  <div className="seg">
                    {(["paper", "ink"] as const).map((r) => (
                      <button
                        key={r}
                        className={s.route === r ? "active" : ""}
                        onClick={() => patch({ route: r })}
                        title={
                          r === "paper"
                            ? "Flood fill inward from the corners. Right whenever the background is a flat colour the artwork does not share."
                            : "Mask what is darker than the local paper or enclosed by a drawn outline. The one that survives pale artwork on pale paper."
                        }
                      >
                        {r === "paper" ? "Paper" : "Ink"}
                      </button>
                    ))}
                  </div>
                  <p className="hint">
                    {s.route === "paper"
                      ? "Floods in from the corners. Fails when the artwork shares a tone with the paper — cream fur on cream paper — because no tolerance separates them."
                      : "Reads drawn outlines instead of colour, so pale artwork survives by being enclosed rather than by being dark. Also divides out uneven paper first."}
                  </p>
                </div>
              )}

              {!usingAlpha && (s.route === "paper" || target === "sticker") && (
                <Slider
                  label="Background tolerance"
                  value={Math.round(shownTolerance * 200) / 2}
                  min={0}
                  max={60}
                  step={0.5}
                  unit="%"
                  onChange={(v) => patch({ ...pinned(), backgroundTolerance: v / 100 })}
                  hint={
                    target === "sticker"
                      ? "Set from the paper's own noise. Lower it if the border is not magenta; raise it if shadows or specks are."
                      : "Raise it until the painted-on border stops being magenta. That is the control that strips it."
                  }
                />
              )}

              {!usingAlpha && target === "artwork" && s.route === "ink" && (
                <>
                  <Slider
                    label="Ink threshold"
                    value={Math.round(s.inkThreshold * 100)}
                    min={2}
                    max={50}
                    step={1}
                    unit="%"
                    onChange={(v) => patch({ inkThreshold: v / 100 })}
                    hint="How much darker than the surrounding paper still counts as artwork."
                  />
                  <Slider
                    label="Edge sensitivity"
                    value={Math.round(s.edgeSensitivity * 100)}
                    min={1}
                    max={30}
                    step={1}
                    unit="%"
                    onChange={(v) => patch({ edgeSensitivity: v / 100 })}
                    hint="How strong a tonal step counts as a drawn outline. Lower it if paper texture is registering as ink; raise it if faint lines are being missed."
                  />
                </>
              )}

              {usingAlpha && (
                <Slider
                  label="Edge threshold"
                  value={Math.round(s.edgeThreshold * 100)}
                  min={20}
                  max={80}
                  step={1}
                  unit="%"
                  onChange={(v) => patch({ edgeThreshold: v / 100 })}
                  hint="Feathered alpha moves the boundary, which is why this is a control and not a constant."
                />
              )}
              <Slider
                label="Smoothing"
                value={s.smoothing}
                min={0}
                max={5}
                step={1}
                unit=" px"
                onChange={(v) => patch({ smoothing: v })}
              />
              <label className="check">
                <input
                  type="checkbox"
                  checked={s.keepHoles}
                  onChange={(e) => patch({ keepHoles: e.target.checked })}
                />
                Keep holes
              </label>
              <p className="hint">
                Off by default: stickers are cut on their outline, so you almost never
                want the hole in a donut cut out.
              </p>
              <label className="check">
                <input
                  type="checkbox"
                  checked={showMask}
                  onChange={(e) => setShowMask(e.target.checked)}
                />
                Show what will be traced
              </label>
            </section>

            <section>
              <h2>Cut</h2>
              <Slider
                label="Border"
                value={shownBorder}
                min={-1}
                max={5}
                step={0.1}
                unit=" mm"
                onChange={(v) => patch({ ...pinned(), border_mm: v })}
                hint="+2 mm is the classic white sticker border. 0 cuts on the artwork edge."
              />
              <div className="seg" role="group" aria-label="Border width presets">
                {[0, 1, 2, 3].map((mm) => (
                  <button key={mm} className={shownBorder === mm ? "active" : ""}
                    aria-pressed={shownBorder === mm} onClick={() => patch({ ...pinned(), border_mm: mm })}>
                    {mm} mm
                  </button>
                ))}
              </div>
              <button
                className="ghost"
                style={{ width: "100%" }}
                onClick={() => patch({ ...pinned(), border_mm: PHOTO_BORDER_MM })}
              >
                Use {PHOTO_BORDER_MM} mm for a photo
              </button>
              <p className="hint">
                A slightly negative border cuts just inside the artwork, so no white
                fringe shows if the registration drifts.
              </p>
              <Slider
                label="Blade radius"
                value={s.bladeRadius_mm}
                min={0}
                max={2}
                step={0.1}
                unit=" mm"
                onChange={(v) => patch({ bladeRadius_mm: v })}
                hint="A blade cannot turn tighter than this, so anything tighter is removed before it tears. Raise to 1.5 mm for thick or laminated stock."
              />
              <Slider
                label="Curve smoothness"
                value={s.curveTolerance_mm}
                min={0.03}
                max={0.5}
                step={0.01}
                unit=" mm"
                onChange={(v) => patch({ curveTolerance_mm: v })}
                hint="How far the cut may drift from the traced edge to stay smooth. Raise it if a painted border wobbles; fewer nodes, calmer cut."
              />
              <div className="field">
                <span>
                  <span>Border colour</span>
                  <span>{borderColour}</span>
                </span>
                <div className="row wrap">
                  {Object.entries({
                    White: "#ffffff", Pink: "#ffbdcb", Yellow: "#ffe16e", Blue: "#a7d9f5", Green: "#bde7ca",
                  }).map(([name, colour]) => (
                    <button key={name} aria-label={name + " border"} aria-pressed={borderColour === colour}
                      title={name} onClick={() => setBorderColour(colour)}
                      style={{ background: colour, borderRadius: "50%", width: 32, height: 32, padding: 0 }}>
                      {borderColour === colour && "✓"}
                    </button>
                  ))}
                  <input
                    type="color"
                    value={borderColour}
                    onChange={(e) => setBorderColour(e.target.value)}
                    aria-label="Border colour"
                  />
                </div>
                {shownBorder <= 0 && (
                  <div>
                    <p className="hint">Colour needs a positive border width. Adding 1 mm around the
                      artwork adds about 2 mm to each dimension. Check the new size under the preview.</p>
                    <button onClick={() => patch({
                      ...pinned(), target: "artwork", borderAuto: false, border_mm: 1,
                    })}>Add a 1 mm border</button>
                  </div>
                )}
              </div>
            </section>

            <section data-tour="cutpath-export">
              <h2>Export</h2>
              {!ready && <p className="hint" role="status">
                {exporting ? "Preparing files…" : opening || busy
                  ? "Exports will be available when the preview is ready."
                  : "Adjust the trace until a cut path is visible."}
              </p>}
              <button className="primary" disabled={!ready} style={{ width: "100%" }} onClick={() => void exportCurrent(exportPng)}>
                PNG for Cricut Print Then Cut
              </button>
              <button disabled={!ready} style={{ width: "100%", marginTop: 6 }} onClick={() => void exportCurrent(exportCricutSvg)}>
                SVG cut lines for Cricut
              </button>
              <button
                style={{ width: "100%", marginTop: 6 }}
                disabled={!ready || !cricut}
                onClick={() => void exportCurrent(exportCricut)}
              >
                Cricut — print image + cut line
              </button>
              <div className="row" style={{ marginTop: 6 }}>
                <button className="grow" disabled={!ready} onClick={() => void exportCurrent(exportSvg)}>
                  SVG artwork + cut
                </button>
                <button className="grow" disabled={!ready} onClick={() => void exportCurrent(() => exportPdf(false))}>
                  PDF trim guide
                </button>
              </div>
              <button
                style={{ width: "100%", marginTop: 6 }}
                disabled={!ready}
                onClick={() => void exportCurrent(() => exportPdf(true))}
              >
                PDF with Silhouette marks
              </button>
              <p className="hint warn">
                The Silhouette registration marks follow the published layout but have not
                been verified against a real cut. Test one sheet before trusting them.
              </p>
              <p className="hint">
                <strong>Cricut — print image + cut line</strong> gives Design Space the cut
                path as a shape, so it cuts this path instead of tracing its own.{" "}
                <strong>PNG for Cricut</strong> is the single-file route: Design Space
                re-traces the transparent edge, which is quicker but less exact.{" "}
                <strong>SVG cut lines</strong> is the cut line on its own, for cutting
                without printing.
              </p>
              <details className="hint">
                <summary>How to actually cut this</summary>
                <p>
                  Every route here is <strong>print then cut</strong>: the printer lays
                  the artwork down, the machine finds the sheet and cuts the path you
                  built here. Print at 100% — no “fit to page”, no scaling — or the
                  millimetres stop being millimetres and the cut lands off the artwork.
                </p>
                <p>
                  <strong>Cricut, exact.</strong> Export{" "}
                  <em>Cricut — print image + cut line</em>. You get two files.
                </p>
                <ol>
                  <li>
                    Upload <code>…-cricut-print.png</code> and choose{" "}
                    <em>Print Then Cut image</em>. Do not remove any background.
                  </li>
                  <li>Upload <code>…-cricut-cut.svg</code>.</li>
                  <li>
                    Check the sizes. The cut line arrives at true size, so it should
                    already read{" "}
                    {cricut ? <strong>{fmtSize(cricut.cut.w, cricut.cut.h)}</strong> : "the size shown here"}.
                    Unlock the print image's proportions and type in{" "}
                    {cricut ? (
                      <strong>{fmtSize(cricut.print.w, cricut.print.h)}</strong>
                    ) : (
                      "the size shown here once a path is built"
                    )}
                    .
                  </li>
                  <li>
                    Select both → <em>Align → Centre</em>. Put the cut line behind
                    (<em>Arrange → Send to Back</em>).
                  </li>
                  <li>
                    Select both → <em>Flatten</em>. It becomes one Print Then Cut layer
                    that cuts round the cut line's outline.
                  </li>
                  <li>
                    Do not add an offset in Design Space, or you get this border plus
                    another one.
                  </li>
                </ol>
                <p>
                  {cricut && cricut.inset_mm === 0
                    ? "On Keep its border there is no added border to tuck Design Space's own trace into, so the print image is the same size as the cut line and the trace may still nudge the edge in places."
                    : `The print image is ${cricut ? `${cricut.inset_mm} mm` : "slightly"} smaller than the cut line all round on purpose: it keeps Design Space's own trace of the image inside the cut line, and the cut line fills that band with the border colour.`}{" "}
                  This has not yet been checked on a real cut — run one sticker before a
                  full sheet.
                </p>
                <p>
                  <strong>Cricut, quick.</strong> Upload <em>PNG for Cricut</em> as a
                  Print Then Cut image. Design Space re-traces the cut line from the
                  transparent edge, so expect it to wander slightly.
                </p>
                <p>
                  <strong>Silhouette.</strong> Open the SVG in Studio. The cut layer
                  comes in as its own group: set it to cut and set the artwork layer to
                  no-cut. Use Studio’s own registration marks in preference to the
                  marks in the PDF here, which are still unverified.
                </p>
                <p>
                  <strong>Anything else</strong> — a plotter, a print shop, a die
                  maker: send the SVG. It is real geometry in millimetres with the cut
                  on a separate layer, which is what a cutter wants and what a raster
                  never is.
                </p>
                <p>
                  Cut one sheet before cutting forty. Print the reference card and
                  measure its 100 mm rule first: if that comes out at 100 mm, the
                  printer is honest and everything else here will be too.
                </p>
              </details>
            </section>

            {result && result.stats.warnings.length > 0 && (
              <section>
                <h2>Worth knowing</h2>
                {result.stats.warnings.map((w) => (
                  <p key={w} className="hint warn">
                    {w}
                  </p>
                ))}
              </section>
            )}
            {error && <p className="hint warn">{error}</p>}
          </>
        )}
      </aside>
    </>
  );
}
