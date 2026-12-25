import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type Project } from "../types";
import {
  checkpoint, nextRevision, pendingJournal, ProjectConflict, recoverJournal, rememberProject,
} from "./db";

const project: Project = {
  id: "first", name: "Holiday", formatId: "a5", spreads: [],
  settings: DEFAULT_SETTINGS, updatedAt: 120,
};

describe("journal revisions", () => {
  it("allows creation only on an unused key", () => {
    expect(nextRevision(undefined, 0)).toBeGreaterThan(0);
    expect(() => nextRevision(project, 0)).toThrow(ProjectConflict);
  });

  it("rejects both stale edits and resurrection after deletion", () => {
    expect(() => nextRevision(project, 119)).toThrow(ProjectConflict);
    expect(() => nextRevision(undefined, 120)).toThrow(ProjectConflict);
  });

  it("advances even within the same millisecond or when the clock goes back", () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(120);
    try {
      const first = nextRevision(project, 120);
      expect(first).toBe(121);
      clock.mockReturnValue(110);
      expect(nextRevision({ ...project, updatedAt: first }, first)).toBe(122);
    } finally {
      clock.mockRestore();
    }
  });
});

describe("tab-local pending journal", () => {
  const storage = new Map<string, string>();
  beforeEach(() => {
    storage.clear();
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      removeItem: (key: string) => storage.delete(key),
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    rememberProject(project.id);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("uses the committed revision even for a pending Undo and rejects a stale recovery", () => {
    expect(checkpoint({ ...project, name: "My edit", updatedAt: 98 }, 120)).toBe(true);
    const latest = { ...project, updatedAt: 121 };
    const draft = recoverJournal(latest)!;
    expect(draft.name).toBe("My edit");
    expect(draft.updatedAt).toBe(120);
    expect(() => nextRevision(latest, draft.updatedAt)).toThrow(ProjectConflict);
  });

  it("discards an already committed checkpoint when the page closed before cleanup", () => {
    checkpoint(project, 120);
    const latest = { ...project, updatedAt: 121 };
    expect(recoverJournal(latest)).toBe(latest);
    expect(pendingJournal()).toBeNull();
  });

  it("restores a first save even when another journal exists", () => {
    checkpoint(project, 0);
    expect(recoverJournal({ ...project, id: "other" })).toEqual({ ...project, updatedAt: 0 });
  });

  it("does not resurrect an existing journal after deletion or mix up projects", () => {
    checkpoint(project, 120);
    expect(recoverJournal(undefined)).toBeUndefined();
    rememberProject("other");
    expect(pendingJournal()).toBeNull();
  });

  it("removes an older checkpoint if a larger draft exceeds the quota", () => {
    checkpoint(project, 120);
    vi.spyOn(sessionStorage, "setItem").mockImplementation(() => { throw new Error("full"); });
    expect(checkpoint({ ...project, name: "My new edit" }, 120)).toBe(false);
    expect(pendingJournal()).toBeNull();
  });
});
