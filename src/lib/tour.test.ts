import { describe, expect, it } from "vitest";
import { GUTTER, GAP, SHEET_MAX_W, placeCard, TOUR } from "./tour";
import type { Rect, Side, Size } from "./tour";
import { MODES } from "./modes";

const VIEW: Size = { w: 1600, h: 900 };
const CARD: Size = { w: 380, h: 220 };

const within = (p: { left: number; top: number }, card: Size, view: Size): boolean =>
  p.left >= GUTTER - 0.001 &&
  p.top >= GUTTER - 0.001 &&
  p.left + card.w <= view.w - GUTTER + 0.001 &&
  p.top + card.h <= view.h - GUTTER + 0.001;

describe("putting the card beside the thing it describes", () => {
  it("goes below when there is room below", () => {
    const target: Rect = { x: 700, y: 20, w: 200, h: 40 };
    const p = placeCard(target, CARD, VIEW, "below");
    expect(p.side).toBe("below");
    expect(p.top).toBeCloseTo(target.y + target.h + GAP, 6);
    // Centred on the target.
    expect(p.left + CARD.w / 2).toBeCloseTo(target.x + target.w / 2, 6);
  });

  it("flips above when below is out of room", () => {
    const target: Rect = { x: 700, y: 800, w: 200, h: 60 };
    const p = placeCard(target, CARD, VIEW, "below");
    expect(p.side).toBe("above");
    expect(p.top).toBeCloseTo(target.y - CARD.h - GAP, 6);
  });

  it("sits left of a right-hand rail, which is what the rail steps want", () => {
    // A section in the right rail: plenty of room to its left, none to its right.
    const target: Rect = { x: 1320, y: 200, w: 260, h: 180 };
    const p = placeCard(target, CARD, VIEW, "left");
    expect(p.side).toBe("left");
    expect(p.left).toBeCloseTo(target.x - CARD.w - GAP, 6);
    // Vertically centred on the section.
    expect(p.top + CARD.h / 2).toBeCloseTo(target.y + target.h / 2, 6);
  });

  it("honours the preferred side even when another would also fit", () => {
    // Room on every side. "left" must not quietly become "below".
    const target: Rect = { x: 700, y: 400, w: 160, h: 80 };
    expect(placeCard(target, CARD, VIEW, "left").side).toBe("left");
    expect(placeCard(target, CARD, VIEW, "right").side).toBe("right");
    expect(placeCard(target, CARD, VIEW, "above").side).toBe("above");
    expect(placeCard(target, CARD, VIEW, "below").side).toBe("below");
  });

  it("tries the opposite side before wandering off to a perpendicular one", () => {
    // No room left, plenty right, and room below too — "right" is the flip.
    const target: Rect = { x: 40, y: 300, w: 200, h: 80 };
    expect(placeCard(target, CARD, VIEW, "left").side).toBe("right");
  });

  it("clamps rather than hanging off the edge", () => {
    for (const target of [
      { x: 0, y: 0, w: 60, h: 30 },
      { x: VIEW.w - 60, y: 0, w: 60, h: 30 },
      { x: 0, y: VIEW.h - 30, w: 60, h: 30 },
      { x: VIEW.w - 60, y: VIEW.h - 30, w: 60, h: 30 },
    ]) {
      const p = placeCard(target, CARD, VIEW, "below");
      expect(within(p, CARD, VIEW)).toBe(true);
    }
  });

  it("stays on screen for a target anywhere, on any preferred side", () => {
    // The property that matters: a card you cannot see is a card you cannot
    // dismiss, so no position of any anchor may push it off the window.
    const sides: Side[] = ["above", "below", "left", "right"];
    for (let x = -40; x <= VIEW.w + 40; x += 97) {
      for (let y = -40; y <= VIEW.h + 40; y += 83) {
        for (const side of sides) {
          const p = placeCard({ x, y, w: 180, h: 120 }, CARD, VIEW, side);
          expect(within(p, CARD, VIEW)).toBe(true);
        }
      }
    }
  });

  it("copes with a card taller than the window it has to fit in", () => {
    const tall: Size = { w: 380, h: 2000 };
    const p = placeCard({ x: 700, y: 400, w: 100, h: 50 }, tall, VIEW, "below");
    // It cannot fit, so it is pinned to the gutter rather than placed off-screen.
    expect(p.top).toBe(GUTTER);
    expect(p.left).toBeGreaterThanOrEqual(GUTTER);
  });

  it("pins the card to the bottom on a narrow window", () => {
    const phone: Size = { w: 420, h: 860 };
    const p = placeCard({ x: 10, y: 300, w: 400, h: 80 }, { w: 396, h: 240 }, phone, "left");
    expect(p.side).toBe("sheet");
    expect(p.top).toBeCloseTo(phone.h - 240 - GUTTER, 6);
  });

  it("treats the sheet threshold as the switch-over point", () => {
    const card: Size = { w: 360, h: 200 };
    const target: Rect = { x: 100, y: 100, w: 80, h: 40 };
    expect(placeCard(target, card, { w: SHEET_MAX_W - 1, h: 900 }, "below").side).toBe("sheet");
    expect(placeCard(target, card, { w: SHEET_MAX_W, h: 900 }, "below").side).toBe("below");
  });

  it("pins the card when there is nothing to point at", () => {
    // A step whose controls are not on the page still has to be readable.
    const p = placeCard(null, CARD, VIEW, "left");
    expect(p.side).toBe("sheet");
    expect(within(p, CARD, VIEW)).toBe(true);
  });
});

describe("the tour itself", () => {
  it("starts with the promise and the reference card, not with whatever tool you are on", () => {
    // The order is the advice. Calibration before tools is the whole point.
    expect(TOUR[0].id).toBe("promise");
    const firstTool = TOUR.find((s) => s.mode)?.mode;
    expect(firstTool).toBe("card");
  });

  it("visits every one of the four tools", () => {
    const visited = new Set(TOUR.flatMap((s) => (s.mode ? [s.mode] : [])));
    for (const m of MODES) expect(visited.has(m.id)).toBe(true);
  });

  it("walks the tools in the order the switcher offers them", () => {
    // A tour that jumps about teaches the wrong mental model of the app.
    const order = MODES.map((m) => m.id);
    const seen: string[] = [];
    for (const s of TOUR) {
      if (s.mode && seen[seen.length - 1] !== s.mode) seen.push(s.mode);
    }
    expect(seen).toEqual(order.filter((m) => seen.includes(m)));
    // And never doubles back to a tool it has already left.
    expect(new Set(seen).size).toBe(seen.length);
  });

  it("gives every step a unique id, since the dots and the e2e key off them", () => {
    const ids = TOUR.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("anchors every step to something, with a fallback where the control is conditional", () => {
    for (const s of TOUR) {
      expect(s.anchor && s.anchor.length).toBeGreaterThan(0);
      for (const sel of s.anchor ?? []) expect(sel).toMatch(/^\[data-tour="[a-z-]+"\]$/);
    }
    // The panels whose controls only appear once a file is dropped must offer a
    // second anchor, or those steps would show with no spotlight at all.
    for (const id of ["sizer", "cutpath-width", "cutpath-export"]) {
      const step = TOUR.find((s) => s.id === id);
      expect(step?.anchor?.length ?? 0).toBeGreaterThan(1);
    }
  });

  it("says something substantial on every step", () => {
    for (const s of TOUR) {
      expect(s.title.length).toBeGreaterThan(8);
      expect(s.body.length).toBeGreaterThan(80);
    }
  });

  it("ends on the replay button, so the way back in is the last thing shown", () => {
    const last = TOUR[TOUR.length - 1];
    expect(last.mode).toBeUndefined();
    expect(last.anchor?.[0]).toBe('[data-tour="replay"]');
  });
});
