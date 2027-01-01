/**
 * The data model.
 *
 * Everything physical is in millimetres. Crops are normalised 0..1 against the
 * *oriented* source image (i.e. after the placement's 90-degree rotation has
 * been applied), which is what keeps crop maths stable across rotate.
 */

import type { PaperSize } from "./lib/journalPaper";

export type SlotShape = "rect" | "rounded" | "circle" | "arch";

export type Slot = {
  id: string;
  x_mm: number;
  y_mm: number;
  w_mm: number;
  h_mm: number;
  rotation_deg: number;
  shape: SlotShape;
};

export type JournalFormat = {
  id: string;
  name: string;
  page_w_mm: number;
  page_h_mm: number;
  margin_mm: number;
};

export type TemplateTag =
  | "hero"        // one dominant image
  | "grid"        // regular rows and columns
  | "strip"       // filmstrip / repeated band
  | "editorial"   // tall, asymmetric, generous whitespace
  | "collage"     // overlapping or rotated, scrapbook feel
  | "writing"     // leaves deliberate space for text
  | "seasonal";   // works well for a dated/event spread

/** Reserved space on the journal page. Guides never take photos or generate prints. */
export type DecorationGuide = {
  kind: "washi" | "sticker" | "notes";
  x_mm: number;
  y_mm: number;
  w_mm: number;
  h_mm: number;
};

export type Template = {
  id: string;
  formatId: string;
  name: string;
  /** Why you'd reach for this one. Shown on hover in the picker. */
  note: string;
  tags: TemplateTag[];
  /**
   * Where the layout came from. Hand-authored ones are the considered set;
   * generated ones apply one rule across every format. Both are pickable —
   * the picker groups them so near-identical names stay tellable apart.
   */
  origin?: "authored" | "generated";
  /** Chosen explicitly in the layout picker, never by Arrange a trip. */
  manualOnly?: boolean;
  guides?: DecorationGuide[];
  slots: Slot[];
};

/** Normalised crop rect in oriented-image space. Values are 0..1. */
export type Crop = { x: number; y: number; w: number; h: number };

export type Quarter = 0 | 90 | 180 | 270;

export type Placement = {
  slotId: string;
  assetId: string;
  crop: Crop;
  rotation: Quarter;
  /**
   * Spec extension: fine straighten angle in degrees, clockwise-positive in
   * image space (y down). The crop rect rotates rigidly about its own centre,
   * so at 0 this degenerates exactly to the spec's axis-aligned crop.
   */
  straighten_deg: number;
  copies: 1 | 2 | 3 | 4;
  /** Per-slot shape override. Falls back to the template slot's own shape. */
  shape?: SlotShape;
};

export type Spread = {
  id: string;
  templateId: string;
  placements: Placement[];
  /** Optional horizontal edits belong to the frame on this page, even if its photo moves. */
  frames?: Record<string, FrameWidth>;
};

export type FrameWidth = Pick<Slot, "x_mm" | "w_mm">;

export type Asset = {
  id: string;
  name: string;
  type: string;
  w_px: number;
  h_px: number;
  blob: Blob;
  /** Import order in the shared tray. Legacy assets keep their existing order. */
  trayOrder?: number;
  /**
   * When the photo was taken, so a trip can be put back in the order it
   * happened. Optional: photos added before this existed have no time, and a
   * stripped EXIF block leaves the file date as the best guess — which is why
   * `timeSource` says which one it is rather than letting the UI assume.
   */
  takenAt?: number;
  timeSource?: "exif" | "file";
  /**
   * Near-duplicate signature — an 8 x 8 normalised thumbnail, how sharp the
   * photo is, and how much tone it has to compare at all. See `dedupe.ts`.
   * Optional: photos added before this carry none and are never treated as
   * anybody's duplicate.
   */
  thumb?: string;
  sharpness?: number;
  contrast?: number;
};

/**
 * A single photo to be printed at a chosen physical size.
 *
 * `w_mm`/`h_mm` are the finished size and are never inferred downstream —
 * everything after this point reads them verbatim.
 *
 * Spec extensions: `rotation`, `straighten_deg` and `shape` ride along because
 * the renderer cannot reconstruct them from `crop` alone; `label` is the P-ID
 * shared by the layout plan and the sheets.
 */
export type PrintItem = {
  id: string;
  assetId: string;
  crop: Crop;
  rotation: Quarter;
  straighten_deg: number;
  w_mm: number;
  h_mm: number;
  shape: SlotShape;
  fromSpread: string;
  fromSlot: string;
  copies: number;
  label: string;
};

export type SheetPlacement = {
  itemId: string;
  copy: number;
  sheet: number;
  x_mm: number;
  y_mm: number;
  rotated: boolean;
};

export type OutputSettings = {
  /** Printer stock, independent of the journal format. Absent on older journals. */
  paperSize?: PaperSize;
  gap_mm: 0 | 1 | 2 | 3;
  allowRotate: boolean;
  cropMarks: boolean;
  idLabels: boolean;
  shapeGuides: boolean;
  bleed_mm: number;
  /**
   * Open question in the spec: rounded corners look better in journals, but
   * square is what a guillotine gives you for free. Left square by default and
   * switchable per project rather than decided in the seed data.
   */
  cornerStyle: "square" | "rounded";
};

export type Project = {
  id: string;
  name: string;
  formatId: string;
  spreads: Spread[];
  settings: OutputSettings;
  updatedAt: number;
  /** Journal-specific records. These survive undo without adding undo steps. */
  justAddedIds?: string[];
  lastExport?: { signature: string; first: number; last: number };
};

export const DEFAULT_SETTINGS: OutputSettings = {
  paperSize: "a4",
  gap_mm: 0,
  allowRotate: true,
  cropMarks: true,
  // Off: with the default 0 mm gap they would print on every finished photo.
  // The layout plan is always numbered.
  idLabels: false,
  shapeGuides: true,
  bleed_mm: 0,
  cornerStyle: "square",
};
