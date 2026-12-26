/**
 * Cut Path Builder — shared types.
 *
 * The premise: an AI-generated sticker arrives with a white border painted into
 * the pixels. It wobbles, it is soft, and there is no geometry behind it. So we
 * do not trace that edge — we find the artwork proper, throw the fake border
 * away, and build a fresh mathematically-offset one with a real vector path.
 */

/** A binary artwork/not-artwork raster. 1 is artwork. */
export type Mask = {
  data: Uint8Array;
  w: number;
  h: number;
};

export type Pt = { x: number; y: number };

/** A closed ring. The first point is not repeated at the end. */
export type Ring = Pt[];

/** One traced shape: an outer boundary and any holes inside it. */
export type Poly = { outer: Ring; holes: Ring[] };

/**
 * How the artwork gets separated from what it sits on.
 *
 * `paper` floods inward from the corners and is right whenever the background
 * is a flat colour the artwork does not share. `ink` masks what is darker than
 * the local paper or enclosed by a drawn outline, which is the only one of the
 * two that survives pale artwork on pale paper.
 */
export type MaskRoute = "paper" | "ink";

/**
 * What the cut should follow.
 *
 * `sticker` keeps the border that is already in the artwork and cuts on its
 * outer edge — the right answer whenever the border is clean enough to keep.
 * `artwork` throws that border away and builds a new one.
 */
export type CutTarget = "sticker" | "artwork";

/** `auto` looks at the image and picks one of the two; see `chooseTarget`. */
export type TargetSetting = CutTarget | "auto";

export type CutPathSettings = {
  target: TargetSetting;
  /**
   * Rebuild only: match the border that was painted, instead of `border_mm`.
   * Measured from the image, so it stays right when the width changes.
   */
  borderAuto?: boolean;
  route: MaskRoute;
  /** How far from the corner colour still counts as background. 0..1. */
  backgroundTolerance: number;
  /** Ink route: how much darker than the local paper counts as ink. 0..1. */
  inkThreshold: number;
  /** Ink route: how strong a tonal step counts as a drawn outline. 0..1. */
  edgeSensitivity: number;
  /** Alpha cut-off, for artwork that has an alpha channel. 0..1. */
  edgeThreshold: number;
  /** Morphological open/close radius, in source pixels. */
  smoothing: number;
  /** Die-cut border. Negative cuts inside the artwork edge. */
  border_mm: number;
  /** The blade cannot turn tighter than this. */
  bladeRadius_mm: number;
  /** Cut the hole out of a donut. Almost never what you want. */
  keepHoles: boolean;
  /** How closely the cut curve hugs the traced edge. Higher is smoother. */
  curveTolerance_mm: number;
  /** Finished width. Set by the user, never inferred. */
  width_mm: number;
};

export const DEFAULT_CUTPATH: CutPathSettings = {
  target: "artwork",
  route: "paper",
  backgroundTolerance: 0.12,
  inkThreshold: 0.12,
  edgeSensitivity: 0.06,
  edgeThreshold: 0.5,
  smoothing: 2,
  border_mm: 2,
  bladeRadius_mm: 1,
  keepHoles: false,
  curveTolerance_mm: 0.08,
  width_mm: 48,
};

/**
 * Photos want a slight negative offset so no white fringe shows if registration
 * drifts; stickers want the classic positive border.
 */
export const PHOTO_BORDER_MM = -0.5;

/** Curve nodes per sticker. Past this the plotter stutters and the cut jitters. */
export const NODE_BUDGET = 250;

/** The border and width that suit a sticker whose own border is being kept. */
export const KEEP_BORDER: Pick<CutPathSettings, "target" | "border_mm" | "bladeRadius_mm"> = {
  target: "sticker",
  border_mm: 0,
  bladeRadius_mm: 0.5,
};

export type CutPathStats = {
  stickers: number;
  /** Sticker groups found before inset and blade cleanup, and those lost to it. */
  detectedStickers: number;
  missingStickers: number;
  /** What the cut followed — the answer `auto` came to, or the one that was set. */
  target: CutTarget;
  /** The border and background tolerance actually used, so the sliders can show them. */
  border_mm: number;
  backgroundTolerance: number;
  /** Which route the mask took, so the UI can grey out the control that is idle. */
  source: "alpha" | "background" | "ink";
  nodes: number;
  /** Finished size of the whole cut path, in millimetres. */
  w_mm: number;
  h_mm: number;
  /** RDP tolerance actually used — raised automatically if the budget bit. */
  tolerance_mm: number;
  /**
   * Closest approach between two traced shapes, in mm. Infinity under two
   * shapes. This is the number that predicts whether the border welds the
   * sheet together, so it is worth showing before it does.
   */
  gap_mm: number;
  /** The gap the current border and blade radius need to keep shapes apart. */
  clearance_mm: number;
  warnings: string[];
};

export type CutPathResult = {
  /**
   * The final cut path, in millimetres, origin at the artwork's top-left —
   * the curves flattened finely, so what is previewed is what is cut.
   */
  polys: Poly[];
  /** The same path as cubic Beziers. This is what the vector exports write. */
  curves: import("./curves").CurvePoly[];
  /** The artwork boundary before offsetting, for the on-screen overlay. */
  artwork: Poly[];
  mask: Mask;
  stats: CutPathStats;
};

export const newMask = (w: number, h: number): Mask => ({
  data: new Uint8Array(w * h),
  w,
  h,
});

export const cloneMask = (m: Mask): Mask => ({
  data: new Uint8Array(m.data),
  w: m.w,
  h: m.h,
});
