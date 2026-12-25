import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { Asset, Project } from "../types";
import * as db from "./db";
import { uid } from "./id";

type Session = {
  latest: Project;
  saved: Project | null;
  revision: number;
  blocked: boolean;
  tail: Promise<void>;
};

const SAVED = "Saved in this browser";
const SAVING = "Saving…";
const UNSAVED = "Changes not saved";

/**
 * Revisions belong to the tab's session, not the undo stack. Undoing an edit
 * brings back an older immutable project, but must compare with the revision
 * this tab most recently committed. All writes for one session run in order.
 */
export function useProjectSave(
  project: Project | null,
  sample: boolean,
  assets: Asset[],
  setError: (message: string) => void,
) {
  const session = useRef<Session | null>(null);
  const [conflict, setConflict] = useState(false);
  const [status, setStatus] = useState(SAVED);
  const copying = useRef(false);

  const write = useCallback((remove?: { ids: string[]; clear: boolean }) => {
    const tab = session.current;
    if (!tab) return Promise.resolve(new Set<string>());
    const task = tab.tail.then(async () => {
      if (tab !== session.current || tab.blocked) return null;
      // Re-read the latest snapshot after any previous write finishes.
      const snapshot = tab.latest;
      if (!remove && snapshot === tab.saved) return new Set<string>();
      try {
        const result = await db.saveProject(snapshot, tab.revision, { remove });
        if (tab !== session.current) return null;
        if (result.revision !== tab.revision) {
          tab.revision = result.revision;
          tab.saved = snapshot;
        }
        setStatus(tab.saved === tab.latest ? SAVED : SAVING);
        return result.retained;
      } catch (error) {
        if (tab !== session.current) return null;
        setStatus(UNSAVED);
        if (error instanceof db.ProjectConflict) {
          tab.blocked = true;
          setConflict(true);
        } else {
          setError("Couldn’t save this journal. Check available browser storage before closing.");
        }
        return null;
      }
    });
    tab.tail = task.then(() => {});
    return task;
  }, [setError]);

  useLayoutEffect(() => {
    if (!project || sample) return;
    if (session.current?.latest.id !== project.id) {
      session.current = {
        latest: project,
        saved: project.updatedAt ? project : null,
        revision: project.updatedAt,
        blocked: false,
        tail: Promise.resolve(),
      };
      db.rememberProject(project.id);
      setConflict(false);
    }
    const tab = session.current;
    tab.latest = project;
    if (tab.blocked) return;
    setStatus(tab.saved === project ? SAVED : SAVING);
    const save = () => { void write(); };
    // Existing journals start clean. A new one needs its first revision
    // before another tab can open it, even if no edits have been made yet.
    if (!tab.revision) save();
    const timer = tab.revision && tab.saved !== project ? window.setTimeout(save, 400) : undefined;
    window.addEventListener("pagehide", save);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", save);
    };
  }, [project, sample, write]);

  async function flush() {
    const tab = session.current;
    if (!tab) return true;
    // A save may have been pending as the user made a final edit.
    do {
      if (!(await write()) || session.current !== tab) return false;
    } while (tab.saved !== tab.latest);
    return true;
  }

  async function saveCopy() {
    const tab = session.current;
    if (!tab?.blocked || copying.current) return null;
    copying.current = true;
    const snapshot = tab.latest;
    const copy = { ...snapshot, id: uid("prj"), name: (snapshot.name || "My journal").slice(0, 53) + " (copy)" };
    try {
      const { revision } = await db.saveProject(copy, 0, { recover: assets });
      if (tab !== session.current || tab.latest !== snapshot) return null;
      return { ...copy, updatedAt: revision };
    } catch {
      setError("Couldn’t save a copy. Check available browser storage and try again.");
      return null;
    } finally {
      copying.current = false;
    }
  }

  return {
    status,
    conflict,
    flush,
    remove: (ids: string[], clear = false) => write({ ids, clear }),
    saveCopy,
  };
}
