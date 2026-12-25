import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { Asset, Project } from "../types";
import * as db from "./db";
import { uid } from "./id";

type Session = {
  latest: Project;
  saved: Project | null;
  revision: number;
  blocked: boolean;
  writing: boolean;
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
      tab.writing = true;
      try {
        const result = await db.saveProject(snapshot, tab.revision, { remove });
        if (tab !== session.current) return null;
        if (result.revision !== tab.revision) {
          tab.revision = result.revision;
          tab.saved = snapshot;
          if (tab.latest === snapshot) db.discardCheckpoint();
          else db.checkpoint(tab.latest, tab.revision);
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
      } finally {
        tab.writing = false;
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
        saved: project.updatedAt && db.pendingJournal()?.id !== project.id ? project : null,
        writing: false,
        revision: project.updatedAt,
        blocked: false,
        tail: Promise.resolve(),
      };
      db.rememberProject(project.id);
      setConflict(false);
    }
    const tab = session.current;
    tab.latest = project;
    // Undo can restore tab.saved while a different snapshot is in flight.
    // Keep that undo pending until the earlier write has finished.
    const dirty = tab.saved !== project || tab.writing;
    if (!dirty) {
      db.discardCheckpoint();
      if (!tab.blocked) setStatus(SAVED);
      return;
    }
    const backedUp = db.checkpoint(project, tab.revision);
    if (!tab.blocked) setStatus(SAVING);
    const save = () => { if (!tab.blocked) void write(); };
    const onHidden = () => { if (document.visibilityState === "hidden") save(); };
    const guard = (event: BeforeUnloadEvent) => {
      if (tab.latest === tab.saved && !tab.writing) return;
      event.preventDefault();
      event.returnValue = true;
    };
    // First saves, recovered drafts and browsers without session storage
    // start the IndexedDB write immediately. Only debounce ordinary edits.
    if (!tab.saved || !backedUp) save();
    const timer = tab.saved && backedUp ? window.setTimeout(save, 400) : undefined;
    if (!backedUp) window.addEventListener("beforeunload", guard);
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", save);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("beforeunload", guard);
      document.removeEventListener("visibilitychange", onHidden);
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

  const available = conflict && project ? db.availableDraft(project, assets) : null;

  async function saveCopy() {
    const tab = session.current;
    if (!tab?.blocked || !available || tab.latest !== project || copying.current) return null;
    copying.current = true;
    const snapshot = tab.latest;
    const copy = { ...available.project, id: uid("prj"), name: (snapshot.name || "My journal").slice(0, 53) + " (copy)" };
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
    missingPlacements: available?.missing ?? 0,
    flush,
    remove: (ids: string[], clear = false) => write({ ids, clear }),
    saveCopy,
  };
}
