import { APP_NAME } from "./app";
import type { AppMode } from "./modes";

/**
 * The guided tour.
 *
 * Four tools that all make the same promise, and the promise has an order to
 * it: measure the printer first, because every millimetre after that is
 * measured against a page you have not checked. Nothing in the app says so
 * out loud — it is a hint at the bottom of a panel — so the tour's job is to
 * put that first and the tools second.
 *
 * It drives the tool switcher itself rather than asking you to click things in
 * the right order. That way each step can point at a real control instead of
 * describing where one would be, and the walk is the same every time — the
 * opening steps claim the reference card for the same reason, so a tour
 * replayed from the cut path does not open by telling you to start at the left
 * while showing you the far right. Whatever tool you were on is given back
 * when the tour closes.
 */

export type Side = "above" | "below" | "left" | "right" | "sheet";

export type TourStep = {
  id: string;
  /** Switch to this tool before the step is shown. */
  mode?: AppMode;
  title: string;
  body: string;
  /**
   * Candidate selectors, best first. The first one on the page wins.
   *
   * Several, because half these controls only exist once you have dropped a
   * file in: a step points at the real thing when it is there and the panel it
   * lives in when it is not. With none of them present the step still shows,
   * centred and without a spotlight — the words are the point, and a step that
   * vanished would be a tour that skips the explanation you most need.
   */
  anchor?: string[];
  prefer?: Side;
};

export const TOUR: TourStep[] = [
  {
    id: "promise",
    mode: "card",
    title: "Millimetres, all the way through",
    body: `You say a photo is 54 mm wide and it comes out of the printer 54 mm wide. Everything in ${APP_NAME} is a size you set — nothing is guessed, scaled to fit or rounded to a pixel. There is exactly one thing that can break that, and it is not the app.`,
    anchor: ['[data-tour="title"]'],
    prefer: "below",
  },
  {
    id: "tools",
    mode: "card",
    title: "Four tools, one promise",
    body: "The reference card tells you whether your printer is playing along. The sheet sizer prints artwork somebody else made at its true size. The cut path builds a real vector cut line for a plotter. The journal lays your own photos out on a page. Start at the left.",
    anchor: ['[data-tour="modes"]'],
    prefer: "below",
  },
  {
    id: "card-why",
    mode: "card",
    title: "Do this one first",
    body: "This single page carries shapes at sizes you already know — a 100 mm rule and a 12 mm circle. Print it, put a ruler on it, and you find out in ten seconds whether your printer is telling the truth. Until you have, nothing else here can be trusted, however right it looks on screen.",
    anchor: ['[data-tour="card-preview"]'],
    prefer: "right",
  },
  {
    id: "card-print",
    mode: "card",
    title: "Print at 100%, and nothing else",
    body: "The enemy is called Fit to page, Scale to fit or Shrink to printable area, and it is on by default in most print dialogues. Turn it off, print, then measure the rule. If it reads 100.0 mm you are calibrated. If it reads 97 mm, that is your printer scaling the page — fix the setting rather than the artwork.",
    anchor: ['[data-tour="card-print"]'],
    prefer: "left",
  },
  {
    id: "sizer",
    mode: "sizer",
    title: "Somebody else's sheet, at the right size",
    body: "Drop in a sticker sheet you bought or generated, drag a line across one circle you can measure, and type what it really is — 12 mm. The whole sheet is then rescaled around that one measurement, so what prints is the size your punch expects.",
    anchor: ['[data-tour="sizer-measure"]', '[data-tour="sizer-sheet"]'],
    prefer: "left",
  },
  {
    id: "cutpath-width",
    mode: "cutpath",
    title: "Width is the whole image",
    body: "The cut path throws away a sticker's painted-on border and builds a real mathematical one. It only needs one number from you, and it is the one worth getting right: Width is how wide the entire image is, not how wide one sticker is. Hand it a page of thirty stickers and leave Width at a sticker's width, and every gap shrinks with it until the border welds them into one blob.",
    anchor: ['[data-tour="cutpath-width"]', '[data-tour="cutpath-artwork"]'],
    prefer: "left",
  },
  {
    id: "cutpath-export",
    mode: "cutpath",
    title: "Then cut it",
    body: "Cricut gets the cut path as a shape to cut, rather than a PNG edge to guess at. Silhouette gets registration marks. There is a How to actually cut this section down here with the steps for each, including the two things that ruin a sheet: printing at anything but 100%, and letting Design Space add its own offset on top of this one.",
    anchor: ['[data-tour="cutpath-export"]', '[data-tour="cutpath-artwork"]'],
    prefer: "left",
  },
  {
    id: "journal-trip",
    mode: "journal",
    title: "A trip, arranged",
    body: "Drop a folder of holiday photos into the tray and this puts them in the order they were taken — read from the photos themselves, so two cameras interleave properly — breaks the spreads where the days break, picks a layout to suit each one, and lays out one photo per burst instead of all five attempts. What comes out is ordinary spreads you can then re-crop and re-flow.",
    anchor: ['[data-tour="trip"]'],
    // The journal's photo tray and arranger are in the left rail, unlike every
    // other panel's controls, so this card sits to its right.
    prefer: "right",
  },
  {
    id: "journal-output",
    mode: "journal",
    title: "One PDF, printed at 100%",
    body: "Page one is the layout plan at actual size; after it come the A4 sheets your photos are packed onto, ready for a guillotine. Every sheet carries that same 100 mm rule. Measure it before you cut — it is the last chance to catch a printer that scaled the page, and it costs you one ruler and no paper.",
    anchor: ['[data-tour="journal-output"]'],
    prefer: "left",
  },
  {
    id: "replay",
    title: "That is the whole thing",
    body: "Tour again from here whenever you want it. The order is the only advice worth repeating: card first, then whichever tool you came for, and measure the rule on anything you print before you take a blade to it.",
    anchor: ['[data-tour="replay"]', '[data-tour="title"]'],
    prefer: "below",
  },
];

// ---------------------------------------------------------------------------
// Where the card goes
// ---------------------------------------------------------------------------

export type Rect = { x: number; y: number; w: number; h: number };
export type Size = { w: number; h: number };
export type Placed = { left: number; top: number; side: Side };

/** Below this the rails stack and spotlighting a sliver is pointless. */
export const SHEET_MAX_W = 760;
/** Breathing room between the card and the edge of the window. */
export const GUTTER = 12;
/** Between the card and the thing it is pointing at. */
export const GAP = 14;

const clamp = (v: number, lo: number, hi: number): number =>
  hi < lo ? lo : Math.min(hi, Math.max(lo, v));

const opposite = (s: Side): Side =>
  s === "above" ? "below" : s === "below" ? "above" : s === "left" ? "right" : "left";

/** Room between the target and the window edge on that side. */
const roomOn = (side: Side, t: Rect, view: Size): number => {
  if (side === "above") return t.y - GUTTER;
  if (side === "below") return view.h - (t.y + t.h) - GUTTER;
  if (side === "left") return t.x - GUTTER;
  if (side === "right") return view.w - (t.x + t.w) - GUTTER;
  return 0;
};

const extentOn = (side: Side, card: Size): number =>
  side === "above" || side === "below" ? card.h : card.w;

/**
 * Put the card beside the thing it describes, inside the window.
 *
 * The preferred side is tried first, then its opposite, then the other two, so
 * a step that wants to sit left of a right-hand rail goes left whenever it can
 * and flips rather than wandering. If nothing fits, the roomiest side wins and
 * the card is clamped — overlapping the target slightly is better than hanging
 * off the screen, where it cannot be read or dismissed at all.
 */
export const placeCard = (
  target: Rect | null,
  card: Size,
  view: Size,
  prefer: Side = "below",
): Placed => {
  // No anchor, or a window too narrow to have a beside: pin it to the bottom.
  if (!target || view.w < SHEET_MAX_W || prefer === "sheet") {
    return {
      left: clamp((view.w - card.w) / 2, GUTTER, Math.max(GUTTER, view.w - card.w - GUTTER)),
      top: Math.max(GUTTER, view.h - card.h - GUTTER),
      side: "sheet",
    };
  }

  const order: Side[] = [prefer, opposite(prefer)];
  for (const s of ["below", "above", "right", "left"] as Side[]) {
    if (!order.includes(s)) order.push(s);
  }

  let side = order[0];
  let best = -Infinity;
  for (const candidate of order) {
    const room = roomOn(candidate, target, view);
    if (room >= extentOn(candidate, card) + GAP) {
      side = candidate;
      best = Infinity;
      break;
    }
    if (room > best) {
      best = room;
      side = candidate;
    }
  }

  const maxLeft = Math.max(GUTTER, view.w - card.w - GUTTER);
  const maxTop = Math.max(GUTTER, view.h - card.h - GUTTER);

  if (side === "above" || side === "below") {
    const top =
      side === "below" ? target.y + target.h + GAP : target.y - card.h - GAP;
    return {
      left: clamp(target.x + target.w / 2 - card.w / 2, GUTTER, maxLeft),
      top: clamp(top, GUTTER, maxTop),
      side,
    };
  }

  const left = side === "right" ? target.x + target.w + GAP : target.x - card.w - GAP;
  return {
    left: clamp(left, GUTTER, maxLeft),
    top: clamp(target.y + target.h / 2 - card.h / 2, GUTTER, maxTop),
    side,
  };
};

// ---------------------------------------------------------------------------

const SEEN_KEY = "cutsheet.tour.seen";

/**
 * Whether the tour has been offered before.
 *
 * Unreadable storage counts as seen, deliberately: a private window where
 * nothing persists would otherwise open the tour on every single visit, and a
 * tour you cannot stop being shown is worse than one you never see.
 */
export const hasSeenTour = (): boolean => {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return true;
  }
};

export const markTourSeen = (): void => {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    // Nothing to do — it will be offered again next time.
  }
};
