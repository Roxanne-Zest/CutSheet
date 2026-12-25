import { templateById } from "../data/templates";
import type { Placement, Project, Spread } from "../types";

type Address = { spreadId: string; slotId: string };

export function reorder(spreads: Spread[], id: string, to: number): Spread[] {
  const from = spreads.findIndex((sp) => sp.id === id);
  if (from === -1 || from === to || !Number.isInteger(to) || to < 0 || to >= spreads.length) {
    return spreads;
  }

  const ordered = spreads.slice();
  ordered.splice(to, 0, ...ordered.splice(from, 1));
  return ordered;
}

/**
 * Slot addresses, not asset IDs. A photo may appear several times with
 * different crops and copy counts. The cut shape belongs to the destination.
 * The editor re-normalises the crop against the new slot, as for a re-flow.
 */
export function swapSlots(spreads: Spread[], from: Address, to: Address): Spread[] {
  const locate = (address: Address) => {
    const sp = spreads.find((s) => s.id === address.spreadId);
    if (!sp || !templateById(sp.templateId)?.slots.some((s) => s.id === address.slotId)) {
      return null;
    }
    return { spread: sp, photo: sp.placements.find((p) => p.slotId === address.slotId) };
  };
  const a = locate(from);
  const b = locate(to);
  if (!a?.photo || !b || a.photo === b.photo) return spreads;
  const insert = (source: Placement, dest: Address, old?: Placement) => ({
    ...source, slotId: dest.slotId, shape: old?.shape,
  });
  const moved = insert(a.photo, to, b.photo);
  const back = b.photo && insert(b.photo, from, a.photo);
  return spreads.map((sp) => {
    if (sp !== a.spread && sp !== b.spread) return sp;
    const placements = sp.placements.filter((p) => p !== a.photo && p !== b.photo);
    if (sp === b.spread) placements.push(moved);
    if (sp === a.spread && back) placements.push(back);
    return { ...sp, placements };
  });
}

// Store immutable project metadata only. Photo blobs and decoded bitmaps
// never enter history. Destructive asset removal starts a new history.
export type History = {
  current: Project | null;
  past: Project[];
  future: Project[];
  last?: { group: string; time: number };
};
export type Change = Project | ((p: Project) => Project);
export type Edit =
  | { kind: "undo" | "redo" }
  | { kind: "edit"; change: Change; group?: string; time: number }
  | { kind: "record"; patch: Pick<Project, "justAddedIds" | "lastExport"> }
  | { kind: "reset"; change: Change }
  | { kind: "normalise"; project: Project };

export const emptyHistory: History = { current: null, past: [], future: [] };

export function editHistory(h: History, action: Edit): History {
  const { current, past, future } = h;
  switch (action.kind) {
    case "record": {
      if (!current) return h;
      // Undo changes page content, never which files were imported or printed.
      const apply = (p: Project) => ({ ...p, ...action.patch });
      return { ...h, current: apply(current), past: past.map(apply), future: future.map(apply) };
    }
    case "normalise":
      return { ...h, current: action.project };
    case "undo":
      if (!current || !past.length) return h;
      return { past: past.slice(0, -1), current: past.at(-1)!, future: [...future, current] };
    case "redo":
      if (!current || !future.length) return h;
      return { past: [...past, current], current: future.at(-1)!, future: future.slice(0, -1) };
    case "reset":
    case "edit": {
      const next = typeof action.change === "function"
        ? current && action.change(current) : action.change;
      if (action.kind === "reset" || !current) return { ...emptyHistory, current: next };
      if (current === next) return h;
      const { group, time } = action;
      const coalesce = group && h.last?.group === group && time - h.last.time < 500;
      return {
        current: next,
        past: coalesce ? past : [...past.slice(-39), current],
        future: [],
        last: group ? { group, time } : undefined,
      };
    }
  }
}
