import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, type Placement, type Project, type Spread } from "../types";
import { buildPrintItems, printSignature } from "./printItems";
import { editHistory, emptyHistory, reorder, swapSlots } from "./journalEdits";

const photo: Placement = {
  assetId: "one", slotId: "S1", copies: 2, rotation: 90, straighten_deg: 1,
  crop: { x: 0, y: 0, w: 1, h: 1 }, shape: "arch",
};
const spreads: Spread[] = [
  { id: "a", templateId: "a5-4-grid", placements: [photo, {
    ...photo, slotId: "S2", shape: "circle", copies: 1, rotation: 0,
  }] },
  { id: "b", templateId: "a5-4-grid", placements: [{ ...photo, assetId: "two", shape: "rect" }] },
  { id: "c", templateId: "a5-4-grid", placements: [] },
];
const project: Project = {
  id: "p", name: "My journal", formatId: "a5", updatedAt: 1, settings: DEFAULT_SETTINGS, spreads,
};
const first = { spreadId: "a", slotId: "S1" };
const second = { spreadId: "b", slotId: "S1" };

describe("journal pages", () => {
  it("moves a page without changing any of its contents or the previous order", () => {
    const next = reorder(spreads, "a", 2);
    expect(next).toEqual([spreads[1], spreads[2], spreads[0]]);
    expect(next[2]).toBe(spreads[0]);
    expect(reorder(next, "a", 0)).toEqual(spreads);
    expect(reorder(spreads, "a", -1)).toBe(spreads);
    expect(reorder(spreads, "missing", 1)).toBe(spreads);
  });

  it("swaps by slot even when two copies use the same original and keeps the cut shapes", () => {
    const [page] = swapSlots(spreads, first, { ...first, slotId: "S2" });
    expect(page.placements).toHaveLength(2);
    expect(page.placements).toContainEqual({ ...photo, slotId: "S2", shape: "circle" });
    expect(page.placements).toContainEqual({ ...photo, copies: 1, rotation: 0 });
    expect(spreads[0].placements[0].copies).toBe(2);
  });

  it("swaps across pages or moves to an empty slot without losing or duplicating a print", () => {
    const [a, b, c] = swapSlots(spreads, first, second);
    expect(a.placements).toContainEqual({ ...photo, assetId: "two" });
    expect(b.placements).toEqual([{ ...photo, shape: "rect" }]);
    expect(c).toBe(spreads[2]);
    const moved = swapSlots(spreads, first, { spreadId: "c", slotId: "S4" });
    expect(moved[0].placements).toEqual([spreads[0].placements[1]]);
    expect(moved[2].placements).toEqual([{ ...photo, slotId: "S4", shape: undefined }]);
  });

  it("ignores a stale drop target or empty source", () => {
    for (const dest of [first, { ...second, slotId: "S9" }, { ...first, spreadId: "gone" }]) {
      expect(swapSlots(spreads, first, dest)).toBe(spreads);
    }
    expect(swapSlots(spreads, { ...first, spreadId: "c" }, second)).toBe(spreads);
  });
});

describe("edit history", () => {
  const initial = editHistory(emptyHistory, { kind: "reset", change: project });
  const edit = (name: string, time: number) => ({
    kind: "edit" as const, time, change: { ...project, name }, group: "title",
  });

  it("records the latest import and export without consuming undo or discarding redo", () => {
    const renamed = editHistory(initial, edit("Holiday", 1));
    const undone = editHistory(renamed, { kind: "undo" });
    const patch = { justAddedIds: ["two"], lastExport: { signature: "printed", first: 2, last: 3 } };
    const saved = editHistory(undone, { kind: "record", patch });
    expect(saved.past).toHaveLength(0);
    expect(saved.current).toMatchObject({ ...patch, name: project.name });
    const redone = editHistory(saved, { kind: "redo" });
    expect(redone.current).toMatchObject({ ...patch, name: "Holiday" });
    expect(editHistory(redone, { kind: "undo" }).current).toMatchObject(patch);
  });

  it("compares the printable content independently of a rename, import or save", () => {
    const items = buildPrintItems(project);
    expect(items.length).toBeGreaterThan(0);
    const original = printSignature(project, items);
    const same = { ...project, justAddedIds: ["x"], name: "Trip", updatedAt: 2, settings: { ...project.settings } };
    expect(printSignature(same, buildPrintItems(same))).toBe(original);
    const rebuilt = { ...project, spreads: spreads.map((s) => ({ ...s, id: s.id + "-new" })) };
    expect(printSignature(rebuilt, buildPrintItems(rebuilt))).toBe(original);
    for (const change of [{ copies: 8 }, { rotation: 180 as const }, { shape: "circle" as const },
      { crop: { ...items[0].crop, x: 0.1 } }]) {
      const next = items.map((item, i) => i === 0 ? { ...item, ...change } : item);
      expect(printSignature(project, next)).not.toBe(original);
    }
  });

  it("coalesces rapid edits, supports redo and clears redo after a new edit", () => {
    const next = editHistory(editHistory(initial, edit("A", 1)), edit("Ab", 50));
    const later = editHistory(next, edit("Abc", 800));
    expect(later.past).toHaveLength(2);
    const undone = editHistory(later, { kind: "undo" });
    expect(undone.current?.name).toBe("Ab");
    expect(editHistory(undone, { kind: "undo" }).current).toBe(project);
    expect(editHistory(undone, { kind: "redo" }).current).toBe(later.current);
    expect(editHistory(undone, edit("Start again", 950)).future).toEqual([]);
  });

  it("keeps auto-corrections out of history and never restores deleted photos after a reset", () => {
    const next = editHistory(initial, edit("A", 1));
    const fixed = editHistory(next, { kind: "normalise", project: { ...project, spreads: [] } });
    expect(fixed.past).toEqual([project]);
    const reset = editHistory(fixed, { kind: "reset", change: (p) => ({ ...p, spreads: [] }) });
    expect(editHistory(reset, { kind: "undo" })).toBe(reset);
  });
});
