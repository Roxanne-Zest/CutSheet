import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type Project } from "../types";
import { nextRevision, ProjectConflict } from "./db";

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
