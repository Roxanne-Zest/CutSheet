import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { modules } from "./lib/deferred";
import type {
  Asset,
  FrameWidth,
  OutputSettings,
  Placement,
  Project,
  Slot,
  Spread,
} from "./types";
import { DEFAULT_SETTINGS } from "./types";
import {
  FORMATS,
  formatById,
  templateById,
  templatesForFormat,
} from "./data/templates";
import {
  addQuarter,
  fillCrop,
  normalizeCrop,
  orientedSize,
  remapCropQuarter,
} from "./lib/geometry";
import type { CropContext } from "./lib/geometry";
import { buildPrintItems, printSignature, resolveShape, spreadTemplate } from "./lib/printItems";
import { frameCrop, refitCrop, setFrame } from "./lib/frames";
import { dropCount, formatChangeDrops, remapTemplate } from "./lib/layoutChange";
import { packProject } from "./lib/packProject";
import { journalPaper, sheetCount, type PaperSize } from "./lib/journalPaper";
import { loadSource } from "./lib/raster";
import type { ArrangeReport } from "./lib/autoLayout";
import type { Source } from "./lib/raster";
import * as db from "./lib/db";
import { useProjectSave } from "./lib/useProjectSave";
import { PrintCheck } from "./components/PrintCheck";
import { APP_SLUG } from "./lib/app";
import { uid } from "./lib/id";
import { PhotoTray } from "./components/PhotoTray";
import { LayoutGallery } from "./components/LayoutGallery";
import { createPortal } from "react-dom";
import { JournalBook } from "./components/JournalBook";
import type { SlotRef } from "./components/JournalBook";
import { Icon } from "./components/Icon";
import { editHistory, emptyHistory, reorder, swapSlots } from "./lib/journalEdits";
import type { Change } from "./lib/journalEdits";
import { StudioDialog } from "./components/StudioDialog";
import { JournalTransfer } from "./components/JournalTransfer";
import { authoriseExport, licencePreview } from "./lib/licence";
import { Inspector } from "./components/Inspector";
import { PrintStudio } from "./components/PrintStudio";
import "./studio.css";
import { onDemand } from "./components/onDemand";

const TripArranger = onDemand("Arrange a trip", "TripArranger", modules.trip);

type ImageSize = { w_px: number; h_px: number };

const newProject = (): Project => ({
  id: uid("prj"),
  name: "My journal",
  formatId: "a5",
  spreads: [],
  settings: { ...DEFAULT_SETTINGS },
  updatedAt: 0,
});

/**
 * Crop maths only needs the photo's pixel dimensions, which the Asset already
 * carries. Keeping it off the decoded bitmap means a photo can be placed and
 * cropped the instant it is added, before its ImageBitmap is ready.
 */
const cropContextFor = (
  placement: Placement,
  size: ImageSize,
  slot: Slot,
): CropContext => {
  const o = orientedSize(size.w_px, size.h_px, placement.rotation);
  return {
    iw: o.w,
    ih: o.h,
    aspect: slot.w_mm / slot.h_mm,
    straighten_deg: placement.straighten_deg,
  };
};

/** A layout or format change that would discard photos, held for confirmation. */
type PendingChange =
  | { kind: "template"; templateId: string; name: string; drops: number }
  | { kind: "format"; formatId: string; name: string; drops: number };

type Sample = "sample" | "weekend";
type JournalProps = {
  startWithSample?: Sample;
  actionsRoot: HTMLElement | null;
  active: boolean;
  onPrinterCheck: () => void;
};
type View = "arrange" | "print" | "cut";

export function JournalApp(props: JournalProps) {
  const [session, setSession] = useState<"saved" | Sample | File[]>(props.startWithSample ?? "saved");
  const sample = session === "sample" || session === "weekend";
  return (
    <Editor key={sample ? session : "saved"} {...props} sample={sample} weekend={session === "weekend"}
      initialFiles={Array.isArray(session) ? session : null}
      onStart={(files) => setSession(Array.from(files))}
      onSample={setSession} />
  );
}

function Editor({ actionsRoot, active, onPrinterCheck, sample, weekend, onSample, initialFiles, onStart }: JournalProps & {
  sample: boolean;
  weekend: boolean;
  onSample: (session: Sample | "saved") => void;
  initialFiles: File[] | null;
  onStart: (files: FileList) => void;
}) {
  const [history, dispatch] = useReducer(editHistory, emptyHistory);
  const project = history.current;
  const setProject = (change: Change, group?: string) =>
    dispatch({ kind: "edit", change, group, time: Date.now() });
  const [view, setView] = useState<View>("arrange");
  const [overview, setOverview] = useState(false);
  const [panel, setPanel] = useState<"photos" | "layouts">("layouts");
  const [dialog, setDialog] = useState<"project" | "trip" | "delete" | "proof" | null>(null);
  const [swapping, setSwapping] = useState<SlotRef | null>(null);
  const [showReceipt, setShowReceipt] = useState(false);
  const [cutPosition, setCutPosition] = useState<{ signature: string; index: number } | null>(null);
  const [checkedPaper, setCheckedPaper] = useState<PaperSize | null>(null);
  const exportJob = useRef<AbortController | null>(null);
  const [otherProjects, setOtherProjects] = useState<Project[]>([]);
  const [removing, setRemoving] = useState<Asset | null>(null);
  const [reading, setReading] = useState(false);
  const [transferring, setTransferring] = useState(false);
  const rail = useRef<HTMLElement>(null);
  const [drawer, setDrawer] = useState(false);
  const showPanel = (next: "photos" | "layouts") => {
    setSlotId(null);
    setGalleryMode("change");
    setPending(null);
    setPanel(next);
    setDrawer(true);
    rail.current?.scrollTo(0, 0);
    requestAnimationFrame(() => {
      rail.current?.querySelector<HTMLButtonElement>(".rail-tabs .active")?.focus({ preventScroll: true });
    });
  };
  const [assets, setAssets] = useState<Asset[]>([]);
  const [sources, setSources] = useState<Map<string, Source>>(new Map());
  const [spreadId, setSpreadId] = useState<string | null>(null);
  const [slotId, setSlotId] = useState<string | null>(null);
  // Keep the book in view while using the quick tools. Tapping a frame
  // or Crop opens the full inspector, including precise width controls.
  const [quickEdit, setQuickEdit] = useState(false);
  const [resizing, setResizing] = useState(false);
  useEffect(() => { setResizing(false); }, [spreadId, slotId, view, overview]);
  const [assetId, setAssetId] = useState<string | null>(null);
  const [busy, setBusy] = useState<{ done: number; total: number; label: string } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  // Only an explicit Add spread should append a page to an open journal.
  const [galleryMode, setGalleryMode] = useState<"add" | "change">("change");
  const [pending, setPending] = useState<PendingChange | null>(null);
  /** The spreads as they were before the last arrange, for Undo. */
  const [beforeArrange, setBeforeArrange] = useState<Spread[] | null>(null);
  const saves = useProjectSave(project, sample, assets, setError);

  // A sample gets its own editor session and never touches the saved project.
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const { signal } = controller;
      const data = sample
        ? await modules.sample().then(({ sampleJournal }) => sampleJournal(signal, weekend))
        : await db.loadWorkspace();
      if (signal.aborted) return;
      const loaded = initialFiles ? newProject() : data.project ?? newProject();
      setAssets(data.assets);
      if ("recoveryWarning" in data && data.recoveryWarning) setError(data.recoveryWarning);
      dispatch({ kind: "reset", change: {
        ...loaded, settings: { ...DEFAULT_SETTINGS, ...loaded.settings },
      } });
      setSpreadId(loaded.spreads[0]?.id ?? null);
      if (weekend) {
        setSlotId(loaded.spreads[0]?.placements[0]?.slotId ?? null);
        setQuickEdit(true);
      }
    }
    void load().catch(() => {
      if (!controller.signal.aborted) setError(sample
        ? "Couldn’t open the sample. Check your connection and try again."
        : "Couldn’t open your saved projects. Check that browser storage is available.");
    });
    return () => controller.abort();
  }, [sample, initialFiles, weekend]);

  // ---- decode photos once each
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const next = new Map(sources);
      let changed = false;
      for (const a of assets) {
        if (cancelled) break;
        if (next.has(a.id)) continue;
        try {
          next.set(a.id, await loadSource(a.blob));
          changed = true;
        } catch {
          if (!cancelled) setError("A photo could not be decoded. Add the original again before printing.");
        }
      }
      if (changed && !cancelled) setSources(next);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assets]);

  /**
   * Fill in near-duplicate signatures for photos added before they existed.
   *
   * New photos get one at import; these are the ones already in the browser,
   * and they are signed off the bitmap that has just been decoded for the
   * screen rather than by decoding them a second time.
   */
  useEffect(() => {
    let cancelled = false;
    const missing = assets.filter((a) => !a.thumb && sources.has(a.id));
    if (sample || missing.length === 0) return;

    void (async () => {
      const tools = await modules.photos().catch(() => null);
      if (!tools || cancelled) return;
      const signed: Asset[] = [];
      for (const a of missing) {
        const src = sources.get(a.id);
        if (!src) continue;
        try {
          const signature = tools.photoSignature(src.bitmap, src.w_px, src.h_px);
          if (!signature) continue;
          const next = { ...a, ...signature };
          await db.updateAsset(next);
          signed.push(next);
        } catch {
          // Unsignable is not an error: it simply never counts as a duplicate.
        }
      }
      if (signed.length === 0 || cancelled) return;
      const byId = new Map(signed.map((a) => [a.id, a]));
      setAssets((list) => list.map((a) => byId.get(a.id) ?? a));
    })();

    return () => {
      cancelled = true;
    };
  }, [assets, sources, sample]);

  useEffect(() => () => exportJob.current?.abort(), []);

  /** Pixel dimensions by asset id — available as soon as a photo is added. */
  const dims = useMemo(() => {
    const out = new Map<string, ImageSize>();
    for (const a of assets) out.set(a.id, { w_px: a.w_px, h_px: a.h_px });
    return out;
  }, [assets]);

  const format = project ? formatById(project.formatId) : undefined;
  const templates = useMemo(
    () => (project ? templatesForFormat(project.formatId) : []),
    [project],
  );
  const spread = project?.spreads.find((s) => s.id === spreadId) ?? null;
  const template = spread ? spreadTemplate(spread) : undefined;

  // Refit before paint so a swap never shows or exports the previous aspect ratio.
  useLayoutEffect(() => {
    if (!project || dims.size === 0) return;
    let dirty = false;
    const spreads = project.spreads.map((sp) => {
      const t = spreadTemplate(sp);
      if (!t) return sp;
      const placements = sp.placements.map((p) => {
        const slot = t.slots.find((s) => s.id === p.slotId);
        const size = dims.get(p.assetId);
        if (!slot || !size) return p;
        const ctx = cropContextFor(p, size, slot);
        const fixed = refitCrop(p.crop, ctx);
        const drifted =
          Math.abs(fixed.x - p.crop.x) > 1e-9 ||
          Math.abs(fixed.y - p.crop.y) > 1e-9 ||
          Math.abs(fixed.w - p.crop.w) > 1e-9 ||
          Math.abs(fixed.h - p.crop.h) > 1e-9;
        if (!drifted) return p;
        dirty = true;
        return { ...p, crop: fixed };
      });
      return dirty ? { ...sp, placements } : sp;
    });
    if (dirty) dispatch({ kind: "normalise", project: { ...project, spreads } });
  }, [project, dims]);

  // A warning only covers the arrangement the user saw. A swap, move or
  // removal can change which photos would be dropped, even on the same page.
  useLayoutEffect(() => {
    setGalleryMode("change");
    setPending(null);
  }, [spreadId, project?.spreads]);

  const photoNames = useMemo(() => new Map(assets.map((a) => [a.id, a.name])), [assets]);
  const items = useMemo(() => (project ? buildPrintItems(project) : []), [project]);

  const signature = useMemo(() => project ? printSignature(project, items) : "", [project, items]);
  const ready = project?.lastExport;
  const missingAssets = items.some((p) => !dims.has(p.assetId));

  const paper = journalPaper(project?.settings.paperSize);
  const packed = useMemo(
    () =>
      project
        ? packProject(
            items,
            project.settings.gap_mm,
            project.settings.bleed_mm,
            project.settings.allowRotate,
            paper.id,
          ).result
        : null,
    [items, project, paper],
  );
  // An older version may have used more sheets for the same print settings.
  // Never pair that PDF with a newly compacted cut guide.
  const needsExport = !!ready && (ready.signature !== signature || ready.last - ready.first + 1 !== packed?.sheets);

  /** Photos already sitting in a slot, so an arrange can leave them alone. */
  const placedIds = useMemo(() => {
    const out = new Set<string>();
    for (const sp of project?.spreads ?? []) {
      for (const pl of sp.placements) out.add(pl.assetId);
    }
    return out;
  }, [project]);

  /** Biggest slot each photo has to fill anywhere, for the tray's dot. */
  const worstSlot = useMemo(() => {
    const out = new Map<string, { w: number; h: number }>();
    for (const i of items) {
      const cur = out.get(i.assetId);
      if (!cur || i.w_mm * i.h_mm > cur.w * cur.h) {
        out.set(i.assetId, { w: i.w_mm, h: i.h_mm });
      }
    }
    return out;
  }, [items]);

  // ---- mutations
  const patchSettings = (patch: Partial<OutputSettings>) =>
    setProject((p) => Object.entries(patch).every(([k, v]) => p.settings[k as keyof OutputSettings] === v)
      ? p : { ...p, settings: { ...p.settings, ...patch } });

  const patchSpread = (id: string, fn: (s: Spread) => Spread, group?: string) =>
    setProject((p) => ({
      ...p, spreads: p.spreads.map((s) => (s.id === id ? fn(s) : s)),
    }), group);

  const patchPlacement = (
    target: SlotRef, fn: (p: Placement) => Placement, group?: string,
  ) => {
    patchSpread(target.spreadId, (s) => ({
      ...s,
      placements: s.placements.map((p) => (p.slotId === target.slotId ? fn(p) : p)),
    }), group);
  };

  const showPage = (id: string | null) => {
    // Selecting a slot on the current page is also a return to editing it.
    setGalleryMode("change");
    setPending(null);
    setSpreadId(id);
    setSlotId(null);
    setAssetId(null);
    setDrawer(false);
  };

  const navigate = (next: View) => {
    if (next === "cut" && needsExport) {
      setDialog("proof");
      return;
    }
    setView(next);
    setSwapping(null);
    setDrawer(false);
    setAssetId(null);
    setSlotId(null);
  };

  const travel = (kind: "undo" | "redo") => {
    const next = (kind === "undo" ? history.past : history.future).at(-1);
    if (!next) return;
    dispatch({ kind });
    setSwapping(null);
    setBeforeArrange(null);
    setPending(null);
    showPage(next.spreads.find((s) => s.id === spreadId)?.id ?? next.spreads[0]?.id ?? null);
    if (!buildPrintItems(next).length) navigate("arrange");
    else if (view === "cut") navigate("print");
  };

  const doneWithLayout = () => {
    setPanel("layouts");
    setDrawer(false);
    setAssetId(null);
    setSwapping(null);
    rail.current?.scrollTo(0, 0);
  };

  const addSpread = (templateId: string) => {
    const s: Spread = { id: uid("spr"), templateId, placements: [] };
    setProject((p) => ({ ...p, spreads: [...p.spreads, s] }));
    doneWithLayout();
    setOverview(false);
    setSpreadId(s.id);
    setSlotId(null);
  };

  /**
   * Turn an arranged plan into real spreads.
   *
   * They are ordinary spreads from here on — the arranger picks a layout and a
   * crop-to-fill for each photo and then gets out of the way, so every one of
   * them can be re-flowed, re-cropped or deleted exactly like a hand-built one.
   */
  const applyArrangement = (report: ArrangeReport, scope: "unplaced" | "all") => {
    if (!project) return;
    const made: Spread[] = report.spreads.map((s) => ({
      id: uid("spr"),
      templateId: s.templateId,
      placements: s.placements,
    }));
    if (made.length === 0) return;

    setBeforeArrange(project.spreads);
    setDialog(null);
    doneWithLayout();
    setOverview(false);
    const spreads = scope === "all" ? made : [...project.spreads, ...made];
    setProject({ ...project, spreads });
    setSpreadId(made[0].id);
    setSlotId(null);
    setGalleryMode("change");
    setPending(null);
  };

  const undoArrangement = () => {
    if (!beforeArrange) return;
    setProject((p) => ({ ...p, spreads: beforeArrange }));
    setOverview(false);
    setPanel("layouts");
    setSpreadId(beforeArrange[0]?.id ?? null);
    setSlotId(null);
    setBeforeArrange(null);
  };

  /** Re-flow the current spread. Only reachable from change mode. */
  const applySpreadTemplate = (templateId: string) => {
    if (!spread) return;
    const next = templateById(templateId);
    if (!next) return;
    doneWithLayout();
    patchSpread(spread.id, (s) => ({
      ...s,
      templateId,
      frames: undefined,
      // Keep whatever still has a home in the new layout.
      placements: s.placements.filter((p) => next.slots.some((x) => x.id === p.slotId)),
    }));
    setSlotId(null);
    setPending(null);
    setGalleryMode("change");
  };

  /** Change mode: ask first if photos would be discarded, otherwise just do it. */
  const requestSpreadTemplate = (templateId: string) => {
    if (!spread) return;
    const next = templateById(templateId);
    if (!next) return;
    if (next.id === spread.templateId) {
      setPending(null);
      setDrawer(false);
      return;
    }
    const drops = dropCount(spread.placements, next);
    if (drops > 0) {
      setPending({ kind: "template", templateId, name: next.name, drops });
      return;
    }
    applySpreadTemplate(templateId);
  };

  const removeSpread = (id: string) => {
    if (!project) return;
    const index = project.spreads.findIndex((s) => s.id === id);
    const remaining = project.spreads.filter((s) => s.id !== id);
    setProject((p) => ({ ...p, spreads: remaining }));
    setDialog(null);
    setPending(null);
    showPage((remaining[index] ?? remaining[index - 1])?.id ?? null);
    doneWithLayout();
  };

  const applyFormat = (formatId: string) => {
    setBeforeArrange(null);
    setProject((p) => {
      // Carry each spread to the closest layout the new format offers.
      const spreads = p.spreads.map((s) => {
        const current = templateById(s.templateId);
        const target = current ? remapTemplate(current, formatId) : undefined;
        if (!target) return s;
        return {
          ...s,
          templateId: target.id,
          frames: undefined,
          placements: s.placements.filter((pl) =>
            target.slots.some((x) => x.id === pl.slotId),
          ),
        };
      });
      return { ...p, formatId, spreads };
    });
    setSlotId(null);
    setPending(null);
    setGalleryMode("change");
  };

  const requestFormat = (formatId: string) => {
    if (!project || formatId === project.formatId) return;
    const drops = formatChangeDrops(project.spreads, formatId, templateById);
    if (drops > 0) {
      setPending({
        kind: "format",
        formatId,
        name: formatById(formatId)?.name ?? formatId,
        drops,
      });
      return;
    }
    applyFormat(formatId);
  };

  const placeAsset = (target: SlotRef, targetAssetId: string) => {
    const dest = project?.spreads.find((sp) => sp.id === target.spreadId);
    if (!dest) return;
    const targetSlotId = target.slotId;
    const slot = spreadTemplate(dest)?.slots.find((s) => s.id === targetSlotId);
    const size = dims.get(targetAssetId);
    if (!slot || !size) return;

    const base: Placement = {
      slotId: targetSlotId,
      assetId: targetAssetId,
      crop: { x: 0, y: 0, w: 1, h: 1 },
      rotation: 0,
      straighten_deg: 0,
      copies: 1,
    };
    // Crop-to-fill on drop: any aspect ratio fills its slot.
    base.crop = fillCrop(cropContextFor(base, size, slot));

    patchSpread(target.spreadId, (s) => ({
      ...s,
      placements: [
        ...s.placements.filter((p) => p.slotId !== targetSlotId),
        { ...base, shape: s.placements.find((p) => p.slotId === targetSlotId)?.shape },
      ],
    }));
    setSpreadId(target.spreadId);
    setAssetId(null);
    setSwapping(null);
    setSlotId(null);
    setDrawer(false);
  };

  const rotatePlacement = (turns: number, fill = false) => {
    if (!slotId || !template || !spreadId) return;
    const slot = template.slots.find((s) => s.id === slotId);
    if (!slot) return;
    patchPlacement({ spreadId, slotId }, (p) => {
      const size = dims.get(p.assetId);
      if (!size) return p;
      const rotation = addQuarter(p.rotation, turns);
      const moved = { ...p, rotation, crop: remapCropQuarter(p.crop, turns) };
      const ctx = cropContextFor(moved, size, slot);
      return { ...moved, crop: fill ? fillCrop(ctx) : normalizeCrop(moved.crop, ctx) };
    });
  };

  const changePlacement = (patch: Partial<Placement>) => {
    if (!slotId || !template || !spreadId) return;
    const slot = template.slots.find((s) => s.id === slotId);
    if (!slot) return;
    patchPlacement({ spreadId, slotId }, (p) => {
      const merged = { ...p, ...patch };
      const size = dims.get(merged.assetId);
      if (!size) return merged;
      // Straighten changes the largest crop that fits, so re-check the bounds.
      return { ...merged, crop: normalizeCrop(merged.crop, cropContextFor(merged, size, slot)) };
    }, patch.crop || patch.straighten_deg !== undefined ? `crop:${spreadId}:${slotId}` : undefined);
  };

  const clearSlot = () => {
    if (!spread || !slotId) return;
    patchSpread(spread.id, (s) => ({
      ...s,
      placements: s.placements.filter((p) => p.slotId !== slotId),
    }));
  };

  const addPhotos = async (files: FileList | File[]) => {
    if (reading || sample) return;
    setReading(true);
    setError(null);
    // The picker resets and a drop's FileList expires as soon as the event returns.
    const batch = Array.from(files);
    const tools = await modules.photos().catch(() => null);
    if (!tools) {
      setError("Couldn’t load the photo tools. Check your connection and add the photos again.");
      setReading(false);
      return;
    }
    const added: Asset[] = [];
    const lastOrder = assets.reduce((n, a) => Math.max(n, a.trayOrder ?? 0), 0);
    for (const file of batch) {
      if (!file.type.startsWith("image/")) continue;
      try {
        const [size, when] = await Promise.all([tools.readImageMeta(file), tools.takenAtOf(file)]);
        const asset: Asset = {
          id: uid("ast"),
          name: file.name,
          type: file.type,
          blob: file,
          trayOrder: lastOrder + added.length + 1,
          ...size,
          ...when,
        };
        await db.saveAsset(asset);
        added.push(asset);
      } catch {
        setError(`Could not add ${file.name}. Check the file type and available storage.`);
      }
    }
    if (added.length) {
      dispatch({ kind: "record", patch: { justAddedIds: added.map((a) => a.id) } });
      setAssets((a) => [...a, ...added]);
      setPanel("photos");
      setDrawer(false);
      if (!project?.spreads.length && added.length > 1) setDialog("trip");
    }
    setReading(false);
  };

  // Choose files before leaving the sample. Cancelling the picker leaves the
  // sample in place. A successful selection starts a separate saved journal.
  const importSelection = useEffectEvent((files: File[]) => void addPhotos(files));
  const started = useRef(false);
  useEffect(() => {
    if (!project || !initialFiles || started.current) return;
    started.current = true;
    importSelection(initialFiles);
  }, [initialFiles, project]);

  const removePhoto = async (id: string) => {
    setRemoving(null);
    if (!sample && project) {
      const retained = await saves.remove([id]);
      if (!retained) return;
      if (retained.size) {
        setError("This photo is used in another journal. Remove it from those pages first.");
        return;
      }
    }
    setAssetId(null);
    setSwapping(null);
    // Undoing back to a spread that still points at a deleted photo would put
    // an empty slot on the page and call it the old arrangement.
    setBeforeArrange(null);
    setAssets((a) => a.filter((x) => x.id !== id));
    setSources((s) => {
      const next = new Map(s);
      next.delete(id);
      return next;
    });
    dispatch({ kind: "reset", change: (p) =>
      ({
        ...p,
        justAddedIds: p.justAddedIds?.filter((other) => other !== id),
        spreads: p.spreads.map((s) => ({
          ...s,
          placements: s.placements.filter((pl) => pl.assetId !== id),
        })),
      }),
    });
  };

  /**
   * Empty the tray.
   *
   * The photos only exist in this browser, so this is the one destructive
   * thing in the app that nothing else can undo — hence the confirmation in
   * the tray. Spreads and layouts survive; their slots simply empty, so the
   * project you built is still there to drop a fresh set of photos into.
   */
  const clearPhotos = async () => {
    if (!project) return;
    const retained = sample ? new Set<string>() : await saves.remove(assets.map((a) => a.id), true);
    if (!retained) return;
    if (retained.size) setError("Photos used in other journals were kept in the tray.");
    setSwapping(null);
    setAssets((list) => list.filter((a) => retained.has(a.id)));
    setSources((list) => new Map([...list].filter(([id]) => retained.has(id))));
    setAssetId(null);
    setBeforeArrange(null);
    dispatch({ kind: "reset", change: (p) =>
      ({ ...p, justAddedIds: [], spreads: p.spreads.map((s) => ({ ...s, placements: [] })) }),
    });
  };

  const closeProof = () => {
    exportJob.current?.abort();
    exportJob.current = null;
    setBusy(null);
    setDialog(null);
  };

  const generate = async () => {
    if (!project || !packed || !canPrint || exportJob.current) return;
    const job = new AbortController();
    exportJob.current = job;
    if (!sample && licencePreview()) {
      setBusy({ done: 0, total: 1, label: "Checking your test licence" });
      const authorised = await authoriseExport(job.signal);
      if (job.signal.aborted) return;
      if (!authorised) {
        exportJob.current = null;
        setBusy(null);
        return;
      }
    }
    setError(null);
    setBusy({ done: 0, total: 1, label: "Preparing PDF" });
    try {
      const { generatePdf } = await modules.pdf().catch(() => {
        throw new Error("Couldn’t load the PDF maker. Check your connection and try again. Your journal is still open.");
      });
      job.signal.throwIfAborted();
      const res = await generatePdf({
        project,
        items,
        sources,
        onProgress: (done, total, label) => {
          job.signal.throwIfAborted();
          setBusy({ done, total, label });
        },
      });
      if (job.signal.aborted) return;
      if (res.unplaceable.length || res.sheets !== packed.sheets ||
          res.packResult.placements.length !== packed.placements.length ||
          res.packResult.placements.some((print, i) => {
            const preview = packed.placements[i];
            return print.itemId !== preview.itemId || print.copy !== preview.copy ||
              print.sheet !== preview.sheet || print.rotated !== preview.rotated ||
              print.x_mm !== preview.x_mm || print.y_mm !== preview.y_mm;
          })) {
        throw new Error("The PDF didn’t match the preview. Check the print settings and try again.");
      }
      const blob = new Blob([res.bytes as BlobPart], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const filename = (project.name || APP_SLUG).replace(/[^\w-]+/g, "-");
      a.download = paper.id === "a4" ? `${filename}.pdf` : `${filename}-${paper.id}.pdf`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      dispatch({ kind: "record", patch: { lastExport: {
        signature, first: res.planSheets + 1, last: res.planSheets + res.sheets,
      } } });
      // Browsing a preview before downloading doesn't mean those sheets were cut.
      setCutPosition(null);
      setShowReceipt(true);
    } catch (e) {
      if (!job.signal.aborted) setError(e instanceof Error ? e.message : "Could not build the PDF.");
    } finally {
      if (exportJob.current === job) closeProof();
    }
  };

  useEffect(() => {
    if (!active || dialog) return;
    const shortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable]")) return;
      if (event.key === "Escape") {
        setDrawer(false);
        setSwapping(null);
        setSlotId(null);
        setAssetId(null);
      }
      if (event.key.toLowerCase() === "z" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        travel(event.shiftKey ? "redo" : "undo");
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  });

  if (!project || !format) {
    return <div className="empty-state" role="status">
      {error ?? "Opening your journal…"}
      {error && sample && <button onClick={() => onSample("saved")}>Back to my journal</button>}
    </div>;
  }

  const selectedSlot = template?.slots.find((s) => s.id === slotId);
  const selectedPlacement = spread?.placements.find((p) => p.slotId === slotId);
  const selectedSize = selectedPlacement ? dims.get(selectedPlacement.assetId) : undefined;

  const closeDialog = () => setDialog(null);
  const openProjects = async () => {
    if (!sample) {
      try {
        setOtherProjects((await db.loadProjects()).filter((p) => p.id !== project.id));
      } catch {
        setError("Couldn’t list the journals in this browser.");
        return;
      }
    }
    setDialog("project");
  };
  const switchProject = async (next: Project) => {
    try {
      if (!(await saves.flush())) { closeDialog(); return; }
      // Another tab may have created or changed this journal since the switcher
      // opened. Read the project and its tray in the same transaction.
      const fresh = await db.loadWorkspace(next.id);
      const latest = next.updatedAt ? fresh.project : next;
      if (!latest) {
        setError("This journal is no longer available. Your current journal is still open.");
        closeDialog();
        return;
      }
      const ids = new Set(fresh.assets.map((a) => a.id));
      setSources((old) => new Map([...old].filter(([id]) => ids.has(id))));
      setAssets(fresh.assets);
      dispatch({ kind: "reset", change: {
        ...latest, settings: { ...DEFAULT_SETTINGS, ...latest.settings },
      } });
      setCutPosition(null);
      setError(null);
      showPage(latest.spreads[0]?.id ?? null);
      setBeforeArrange(null);
      setOverview(false);
      doneWithLayout();
      setShowReceipt(false);
      closeDialog();
    } catch {
      closeDialog();
      setError("Couldn’t switch journals. Check browser storage and try again.");
    }
  };
  const openTrip = () => {
    if (missingAssets) {
      setError("A photo is missing. Reopen this journal before rearranging to protect your pages.");
      return;
    }
    setDrawer(false);
    if (assets.length) setDialog("trip");
    else rail.current?.querySelector<HTMLInputElement>('input[type="file"]')?.click();
  };
  const openSample = async (which: Sample = "sample") => {
    if (reading) return;
    if (!sample) {
      try {
        if (!(await saves.flush())) { closeDialog(); return; }
      } catch {
        setError("Couldn’t save your work before opening the sample. Check your storage.");
        closeDialog();
        return;
      }
    }
    onSample(sample ? "saved" : which);
  };

  const switchSlots = (from: SlotRef, to: SlotRef) => {
    const spreads = swapSlots(project.spreads, from, to);
    if (spreads !== project.spreads) setProject({ ...project, spreads });
    setSwapping(null);
    showPage(to.spreadId);
  };
  const select = (target: SlotRef) => {
    if (swapping) switchSlots(swapping, target);
    else if (assetId) placeAsset(target, assetId);
    else {
      showPage(target.spreadId);
      setQuickEdit(false);
      setSlotId(target.slotId);
    }
  };
  const count = packed?.sheets ?? 0;
  const notReady = items.some((item) => !sources.has(item.assetId));
  // Leave Print sheets reachable even if the chosen stock fits no photos.
  const allFit = !!count && !packed?.unplaceable.length;
  const canPrint = allFit && !busy && !notReady;
  const reviewPrint = () => setDialog("proof");
  const navigation = (
    <nav className="studio-nav" aria-label="Journal workflow">
      {(["arrange", "print", "cut"] as const).map((step, index) => (
        <button
          key={step}
          aria-current={view === step ? "step" : undefined}
          disabled={(step === "print" && !items.length) || (step === "cut" && !allFit)}
          onClick={() => navigate(step)}
        >
          {["Arrange", "Print sheets", "Cut guide"][index]}
        </button>
      ))}
    </nav>
  );
  const output = (
    <div className="studio-output">
      <button className="ghost" onClick={onPrinterCheck}>
        <Icon name="printer" /> {paper.id === "a4" ? "Printer check" : "A4 printer check"}
      </button>
      <p className="hint">Use {paper.label} at Actual size (100%). Measure the 100 mm rule before cutting.</p>
      {missingAssets && <p className="warn">A photo is missing. Reopen the journal before printing.</p>}
      {notReady && !missingAssets && <p role="status">Waiting for all the photos to load.</p>}
      {sample && <p className="hint">The sample images are small and may print softly.</p>}
      <button className="primary" disabled={!canPrint} onClick={reviewPrint}>
        <Icon name="download" /> Generate {paper.label} PDF
      </button>
    </div>
  );
  // A drag is one undoable edit. Re-fit once on release, preserving zoom
  // and subject position, with the same dimensions used by the preview.
  const resizeFrame = (size?: FrameWidth) => {
    if (!spread || !selectedSlot) return;
    patchSpread(spread.id, (s) => {
      const next = setFrame(s, selectedSlot.id, size);
      const frame = spreadTemplate(next)!.slots.find((sl) => sl.id === selectedSlot.id)!;
      return { ...next, placements: next.placements.map((p) => {
        const image = dims.get(p.assetId);
        if (p.slotId !== frame.id || !image) return p;
        const ctx = cropContextFor(p, image, selectedSlot);
        return { ...p, crop: frameCrop(p.crop, ctx, frame.w_mm / frame.h_mm) };
      }) };
    });
  };
  const inspector = view === "arrange" && spread && selectedSlot && !quickEdit && (
    <aside className="rail right studio-inspector" aria-label={selectedPlacement ? "Edit photo" : "Edit frame"}>
      <section>
        <div className="row">
          <h2 className="grow">{selectedPlacement ? "Edit photo" : "Edit frame"}</h2>
          <button className="ghost" aria-label="Close photo editor" onClick={() => setSlotId(null)}>
            <Icon name="close" />
          </button>
        </div>
        <p className="studio-size">Page {project.spreads.indexOf(spread) + 1} · {selectedSlot.w_mm} × {selectedSlot.h_mm} mm</p>
        <div className="frame-actions">
          {selectedPlacement && <button onClick={() => rotatePlacement(1, true)}
            title="Turn 90° and fill the frame with the largest possible crop">
            <Icon name="rotate" size={16} /> Turn &amp; fill
          </button>}
          <button aria-pressed={resizing} onClick={() => setResizing(!resizing)}>
            <Icon name="resize" size={16} /> Resize frame
          </button>
        </div>
        {spread.frames?.[selectedSlot.id] &&
          <button className="ghost reset-frame" onClick={() => resizeFrame()}>Reset frame width</button>}
        <div className="row inspector-actions">
          {selectedPlacement ? <button className="grow" onClick={() => {
            setSwapping({ spreadId: spread.id, slotId: selectedSlot.id });
            setSlotId(null);
          }}>
            <Icon name="swap" /> Swap
          </button> : <button className="grow" onClick={() => showPanel("photos")}>Photos</button>}
          <button className="grow primary" onClick={() => setSlotId(null)}>Done</button>
        </div>
        {selectedPlacement && selectedSize && <Inspector
          slot={selectedSlot}
          placement={selectedPlacement}
          imageSize={selectedSize}
          shape={resolveShape(selectedSlot, selectedPlacement, project.settings)}
          onChange={changePlacement}
          onRotate={rotatePlacement}
          onClear={clearSlot}
        />}
      </section>
    </aside>
  );
  const quickTools = (
    <div className="quick-tools" role="group" aria-label="Journal edits">
      {view === "arrange" && spread && !overview && <>
        <button className="ghost" title="Crop and edit photo" aria-label="Crop and edit photo"
          aria-pressed={!!inspector}
          disabled={!selectedSlot && !spread.placements.length}
          onClick={() => {
            if (selectedSlot) {
              setQuickEdit(!quickEdit);
              setResizing(false);
            } else if (spread.placements.length) {
              showPage(spread.id);
              setSwapping(null);
              setQuickEdit(false);
              setSlotId(spread.placements[0].slotId);
            }
          }}><Icon name="crop" size={25} /></button>
        <button className="ghost" title="Rotate clockwise" aria-label="Rotate clockwise"
          disabled={!selectedPlacement} onClick={() => rotatePlacement(1)}>
          <Icon name="clockwise" size={25} />
        </button>
      </>}
      <button className="ghost" aria-label="Undo" title="Undo" disabled={!history.past.length}
        onClick={() => travel("undo")}><Icon name="undo" size={24} /></button>
      <button className="ghost" aria-label="Redo" title="Redo" disabled={!history.future.length}
        onClick={() => travel("redo")}><Icon name="redo" size={24} /></button>
    </div>
  );
  const projectButton = (
    <button className="project-name ghost" onClick={() => void openProjects()} disabled={reading} aria-label="Project options">
      <span>{project.name || "My journal"}</span>
      {sample && <small>Sample</small>}
      <Icon name="down" size={15} />
    </button>
  );
  const layouts = (
    <section className="studio-layouts">
      <label className="format-select">Journal size
        <select aria-label="Journal format" value={project.formatId} onChange={(e) => requestFormat(e.target.value)}>
          {FORMATS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name} · {f.page_w_mm} × {f.page_h_mm} mm
            </option>
          ))}
        </select>
      </label>
      {spread && (
        <div className="layout-mode">
          <div className="seg" role="group" aria-label="Layout action">
            <button
              className={galleryMode === "change" ? "active" : ""}
              aria-pressed={galleryMode === "change"}
              onClick={() => { setGalleryMode("change"); setPending(null); }}
            >
              Change layout
            </button>
            <button
              className={galleryMode === "add" ? "active" : ""}
              aria-pressed={galleryMode === "add"}
              onClick={() => { setGalleryMode("add"); setPending(null); }}
            >
              Add spread
            </button>
          </div>
          <div className="layout-target">
            <strong aria-live="polite">
              {galleryMode === "add" ? "Add a new page at the end" :
                <>Page {project.spreads.indexOf(spread) + 1} · {template?.name}</>}
            </strong>
            {galleryMode === "change" && (
              <button className="ghost danger" aria-label={`Delete page ${project.spreads.indexOf(spread) + 1}`}
                onClick={() => setDialog("delete")}><Icon name="trash" size={15} /> Delete</button>
            )}
          </div>
        </div>
      )}

      <LayoutGallery
        templates={templates}
        scale={0.48}
        format={format}
        activeId={galleryMode === "change" ? spread?.templateId : undefined}
        mode={spread ? galleryMode : "add"}
        onPick={(id) =>
          spread && galleryMode === "change"
            ? requestSpreadTemplate(id)
            : addSpread(id)
        }
      />

      {pending && (
        <div className="confirm">
          <b>
            {pending.kind === "template"
              ? `Change to ${pending.name}?`
              : `Switch to ${pending.name}?`}
          </b>
          <p>
            {pending.kind === "template"
              ? `That layout has fewer slots, so ${pending.drops} photo${
                  pending.drops === 1 ? "" : "s"
                } would be removed from this spread.`
              : `The closest layouts in that format are smaller, so ${
                  pending.drops
                } photo${pending.drops === 1 ? "" : "s"} would be removed.`}
            {" "}
            Adding a spread instead keeps everything.
          </p>
          <div className="row">
            <button
              className="grow danger"
              onClick={() =>
                pending.kind === "template"
                  ? applySpreadTemplate(pending.templateId)
                  : applyFormat(pending.formatId)
              }
            >
              Remove {pending.drops} and change
            </button>
            <button className="grow" onClick={() => setPending(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

    </section>
  );

  return (
    <>
      {actionsRoot && createPortal(<>
        {navigation}
        {view !== "arrange" && quickTools}
        <button className="primary" data-tour="journal-output"
          disabled={view === "arrange" ? !items.length : !canPrint}
          onClick={() => view === "arrange" ? navigate("print") : reviewPrint()}>
          {view === "arrange" ? "Print preview" : "Print PDF"}
        </button>
      </>, actionsRoot)}
      {view === "arrange" ? (
        <>
          <aside className={`rail studio-rail${drawer ? " open" : ""}`} ref={rail}>
            <div className="row">
              {projectButton}
              <button className="mobile-only ghost" aria-label="Close sidebar" onClick={() => setDrawer(false)}>
                <Icon name="close" />
              </button>
            </div>
            <div className="seg rail-tabs">
              <button className={panel === "layouts" ? "active" : ""} aria-pressed={panel === "layouts"} onClick={() => showPanel("layouts")}>
                Layouts
              </button>
              <button className={panel === "photos" ? "active" : ""} aria-pressed={panel === "photos"} onClick={() => showPanel("photos")}>
                Photos
              </button>
            </div>
            <section hidden={panel !== "photos"} className="studio-tray">
              <h2>Your photos <span>{assets.length}</span></h2>
              {sample && <p className="hint">Choose your own photos to start a new saved journal. Your existing journals stay in this browser.</p>}
              <PhotoTray
                assets={assets}
                selectedId={assetId}
                worstSlotMm={worstSlot}
                reading={reading}
                addLabel={sample ? "Start with my photos" : "Add photos"}
                onAdd={sample ? onStart : (f) => void addPhotos(f)}
                onSelect={(id) => {
                  setAssetId(id);
                  setSlotId(null);
                  setSwapping(null);
                  if (spread) setDrawer(false);
                }}
                placedCount={placedIds.size}
                onRemove={(id) => setRemoving(assets.find((a) => a.id === id) ?? null)}
                onClearAll={() => void clearPhotos().catch(() => setError("Couldn’t clear the tray."))}
              />
            </section>
            {panel === "layouts" && layouts}
            <div className="studio-footer">
              {items.length > 0 &&
                <button className="ghost paper-count" onClick={() => navigate("print")}>
                  <Icon name="book" size={16} />
                  {project.spreads.length} page{project.spreads.length === 1 ? "" : "s"} <Icon name="next" size={16} />
                  {allFit ? sheetCount(count, paper.id) : `Check ${paper.label} fit`}
                </button>}
              <button data-tour="trip" className="arrange-trip" onClick={openTrip} disabled={reading}>
                <Icon name="magic" /> Arrange a trip
              </button>
              {sample ? <button className="ghost" onClick={() => void openSample()}>Back to my journal</button>
                : <small><Icon name="lock" size={14} /> {saves.status}</small>}
            </div>
          </aside>
          <main className="studio-stage">
            <div className="mobile-only mobile-tools">
              {!drawer && <button aria-label="Project options" title="Project options" onClick={() => void openProjects()} disabled={reading}>
                <Icon name="book" />
              </button>}
              <button onClick={() => showPanel("photos")}><Icon name="image" />Photos</button>
              <button onClick={openTrip}>Arrange a trip</button>
              {sample && <button onClick={() => void openSample()}>Exit sample</button>}
            </div>
            {(spread || history.past.length > 0 || history.future.length > 0) && quickTools}
            {swapping && (
              <div className="studio-instruction" role="status">Choose another photo or an empty slot.
                <button onClick={() => setSwapping(null)}>Cancel</button>
              </div>
            )}
            {assetId && spread &&
              <div className="studio-instruction" role="status">Select a slot to place this photo.
                <button onClick={() => setAssetId(null)}>Cancel</button>
              </div>}
            {spread && template ? (
              <JournalBook
                project={project}
                format={format}
                spreadId={spread.id}
                slotId={slotId}
                sources={sources}
                items={items}
                onSelect={select}
                onResize={resizing || (quickEdit && !!selectedSlot) ? resizeFrame : undefined}
                cornerHandles={quickEdit && !!selectedSlot}
                onDrop={placeAsset}
                onSwap={switchSlots}
                onCrop={(target, crop) => patchPlacement(target, (pl) => ({ ...pl, crop }),
                  `crop:${target.spreadId}:${target.slotId}`)}
                onPage={(id) => {
                  showPage(id);
                  setPanel("layouts");
                }}
                onMove={(id, index) => {
                  setProject({ ...project, spreads: reorder(project.spreads, id, index) });
                  showPage(id);
                }}
                swapping={!!swapping}
                overview={overview}
                onOverview={(open) => { setOverview(open); setSlotId(null); }}
                sample={sample}
                toolbar={
                  <button onClick={() => showPanel("layouts")} aria-label="Choose a layout">
                    <Icon name="layout" /> Layout <span className="toolbar-size">{format.name}</span>
                  </button>
                }
              />
            ) : (
              <div className="empty-state studio-start">
                <div className="sample-pile" aria-hidden="true">
                  {[3, 1, 2].map((n) => <img key={n} src={`/studio/weekend-${n}.jpg`} alt="" />)}
                </div>
                <h2>{assets.length ? "Let’s lay out your photos" : "Start a journal"}</h2>
                <p>Choose your photos, lay them out on the page and print them at the right size for your journal.</p>
                <div className="row wrap">
                  <button className="primary" disabled={reading} onClick={openTrip}>
                    <Icon name={assets.length ? "magic" : "plus"} /> {assets.length ? "Arrange photos" : "Choose photos"}
                  </button>
                  <button onClick={() => showPanel("layouts")}><Icon name="layout" /> Pick a layout</button>
                </div>
                {!sample && <button className="ghost try-sample" disabled={reading} onClick={() => void openSample("weekend")}>
                  Try the two-page sample <Icon name="next" />
                </button>}
                {!sample && <button className="ghost try-sample" disabled={reading} onClick={() => void openSample()}>
                  Try the Amalfi Coast sample <Icon name="next" />
                </button>}
              </div>
            )}
          </main>
          {inspector}
        </>
      ) : packed && (
        <PrintStudio view={view} project={project} photoNames={photoNames} items={items} result={packed}
          index={cutPosition?.signature === signature ? cutPosition.index : 0}
          onMove={(index) => setCutPosition({ signature, index })}
          needsExport={needsExport}
          sources={sources} onSettings={patchSettings} output={output}
          onView={navigate}
          onLocate={(item) => {
            navigate("arrange");
            setOverview(false);
            showPage(item.fromSpread);
            setQuickEdit(false);
            setSlotId(item.fromSlot);
          }}
        />
      )}
      {active && dialog === "proof" && (
        <PrintCheck items={items} sizes={dims} sheets={count} settings={project.settings}
          busy={busy} changed={needsExport} canPrint={canPrint}
          checked={checkedPaper === paper.id} onChecked={(checked) => setCheckedPaper(checked ? paper.id : null)}
          onClose={closeProof} onCheck={onPrinterCheck} onGenerate={() => void generate()} />
      )}
      {active && dialog === "trip" &&
        <StudioDialog title="Arrange a trip" onClose={closeDialog}>
          {!project.spreads.length && <label className="field">Journal size
            <select value={project.formatId} onChange={(e) => requestFormat(e.target.value)}>
              {FORMATS.map((f) => <option key={f.id} value={f.id}>
                {f.name} · {f.page_w_mm} × {f.page_h_mm} mm
              </option>)}
            </select>
          </label>}
          <TripArranger
            assets={assets}
            items={items}
            justAddedIds={project.justAddedIds ?? null}
            placedIds={placedIds}
            templates={templates}
            formatName={format.name}
            spreads={project.spreads}
            onArrange={applyArrangement}
            onUndo={undoArrangement}
            canUndo={beforeArrange !== null}
          />
        </StudioDialog>}
      {active && removing && (
        <StudioDialog title="Remove this photo?" onClose={() => setRemoving(null)}>
          <p>{removing.name} will be removed from the tray and every page of this journal. You can’t undo this.</p>
          <div className="row">
            <button className="danger" onClick={() => void removePhoto(removing.id)
              .catch(() => setError("Couldn’t remove this photo."))}>Remove photo</button>
            <button onClick={() => setRemoving(null)}>Cancel</button>
          </div>
        </StudioDialog>
      )}
      {active && dialog === "delete" && spread &&
        <StudioDialog title={`Delete page ${project.spreads.indexOf(spread) + 1}?`} onClose={closeDialog}>
          <p>Your photos will stay in the tray. You can undo this change.</p>
          <div className="row">
            <button className="danger" onClick={() => removeSpread(spread.id)}>Delete page</button>
            <button onClick={closeDialog}>Cancel</button>
          </div>
        </StudioDialog>}
      {active && dialog === "project" &&
        <StudioDialog title="Your project" onClose={() => { if (!transferring) closeDialog(); }}>
          <fieldset className="project-options" disabled={transferring}>
          <label>Project name
            <input type="text" value={project.name} maxLength={60}
              onChange={(e) => setProject({ ...project, name: e.target.value }, "name")} />
          </label>
          <button className="primary" onClick={closeDialog}>Done</button>
          {!sample && <JournalTransfer project={project} assets={assets} onBusy={setTransferring}
            beforeRestore={saves.flush} onRestore={switchProject} />}
          <hr />
          {!sample && <>
            {otherProjects.length > 0 && <>
              <h3>Open a saved journal</h3>
              {otherProjects.map((p) =>
                <button key={p.id} className="saved-journal" onClick={() => void switchProject(p)}>
                  {p.name || "My journal"} · {p.spreads.length} {p.spreads.length === 1 ? "page" : "pages"}
                </button>)}
            </>}
            <p className="hint">All your journals share the photo tray in this browser.</p>
            <button onClick={() => void switchProject(newProject())}>New project</button>
          </>}
          {!sample && <button onClick={() => void openSample("weekend")} disabled={reading}>Try the two-page sample</button>}
          <button onClick={() => void openSample()} disabled={reading}>
            {sample ? "Back to my journal" : "Try the Amalfi Coast sample"}
          </button>
          <p className="hint">Sample edits are temporary. Your own photos go into a separate saved journal.</p>
          </fieldset>
        </StudioDialog>}
      {saves.conflict ? (
        <div className="studio-status" role="alert">
          <span>This journal changed in another tab. Keep these edits in a separate journal. {error}</span>
          <button onClick={async () => {
            const copy = await saves.saveCopy();
            if (copy) {
              setError(null);
              dispatch({ kind: "reset", change: copy });
              setBeforeArrange(null);
              setShowReceipt(false);
            }
          }}>{saves.missingPlacements > 0 ? "Save a copy without missing photos" : "Save a copy"}</button>
        </div>
      ) : (reading || error || (showReceipt && ready && !needsExport)) && (
        <div className="studio-status" role="status">
          {reading ? "Adding photos… Wait for this batch before adding more." : error ||
            (ready && (ready.first === 1
              ? <>PDF ready. Print all pages on {paper.label} paper at 100%.</>
              : <>PDF ready. Print {ready.first === ready.last
                ? `page ${ready.first}` : `pages ${ready.first}–${ready.last}`} on photo paper at 100%.
                The layout plan comes first.</>))}
          {!reading && !error && ready && view !== "cut" &&
            <button className="receipt-guide" onClick={() => {
              setShowReceipt(false);
              setCutPosition(null);
              navigate("cut");
            }}>
              Show cut guide
            </button>}
          {!reading && <button onClick={() => { setShowReceipt(false); setError(null); }} aria-label="Dismiss">
            <Icon name="close" />
          </button>}
        </div>
      )}
    </>
  );
}
