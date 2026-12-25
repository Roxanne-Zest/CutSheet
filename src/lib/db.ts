import { openDB } from "idb";
import type { DBSchema, IDBPDatabase } from "idb";
import type { Asset, Project } from "../types";

/**
 * Everything lives in the browser. No backend for v1 — projects and photo
 * blobs go in IndexedDB.
 */

type StoredAsset = Omit<Asset, "blob"> & { blob: Blob };

interface AppDB extends DBSchema {
  projects: { key: string; value: Project };
  assets: { key: string; value: StoredAsset };
}

let dbPromise: Promise<IDBPDatabase<AppDB>> | null = null;

const db = (): Promise<IDBPDatabase<AppDB>> => {
  dbPromise ??= openDB<AppDB>("cutsheet", 1, {
    upgrade(database) {
      if (!database.objectStoreNames.contains("projects")) {
        database.createObjectStore("projects", { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains("assets")) {
        database.createObjectStore("assets", { keyPath: "id" });
      }
    },
  });
  return dbPromise;
};

export class ProjectConflict extends Error {}

// updatedAt is the existing per-project save token. A new project has no
// stored record. Increment even if two edits land in a single clock tick.
export function nextRevision(stored: Project | undefined, expected: number): number {
  if (stored ? !expected || stored.updatedAt !== expected : expected !== 0) {
    throw new ProjectConflict("This journal changed in another tab.");
  }
  return Math.max(Date.now(), expected + 1);
}

const assetIds = (project: Project) =>
  project.spreads.flatMap((s) => s.placements.map((p) => p.assetId));

type WriteOptions = {
  // Remove a single photo unless shared, or clear all slots and keep shared photos.
  remove?: { ids: string[]; clear: boolean };
  // Only an explicit Save a copy can recover photos deleted in another tab.
  recover?: Asset[];
};

/**
 * Compare and write in one read/write transaction, including the shared tray.
 * No stale tab can remove another tab's photos or commit a dangling placement.
 */
export async function saveProject(project: Project, expected: number, options: WriteOptions = {}) {
  const tx = (await db()).transaction(["projects", "assets"], "readwrite");
  const projects = tx.objectStore("projects");
  const assets = tx.objectStore("assets");
  const retained = new Set<string>();
  try {
    const revision = nextRevision(await projects.get(project.id), expected);
    let next = { ...project, updatedAt: revision };
    const { remove, recover } = options;
    if (remove) {
      const shared = new Set((await projects.getAll())
        .filter((p) => p.id !== project.id)
        .flatMap(assetIds));
      const ids = new Set(remove.ids);
      for (const id of ids) if (shared.has(id)) retained.add(id);
      if (retained.size && !remove.clear) {
        await tx.done;
        return { revision: expected, retained };
      }
      next = { ...next, spreads: next.spreads.map((spread) => ({
        ...spread,
        placements: remove.clear ? [] : spread.placements.filter((p) => !ids.has(p.assetId)),
      })) };
    }

    const needed = new Set(assetIds(next));
    if (needed.size) {
      const present = new Set(await assets.getAllKeys());
      for (const id of needed) {
        if (present.has(id)) continue;
        const backup = recover?.find((a) => a.id === id);
        if (!backup) throw new ProjectConflict("A photo was removed in another tab.");
        await assets.add(backup);
      }
    }

    if (remove) {
      for (const id of remove.ids) if (!retained.has(id)) await assets.delete(id);
    }
    await projects.put(next);
    await tx.done;
    return { revision, retained };
  } catch (error) {
    // An application-level conflict does not itself abort an IDB transaction.
    try { tx.abort(); } catch { /* A failed request already aborted it. */ }
    await tx.done.catch(() => {});
    throw error;
  }
}

export const loadProjects = async (): Promise<Project[]> => {
  const all = await (await db()).getAll("projects");
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
};

// Remember the journal in this tab without rewriting a stale project to
// put it at the top of the "recently saved" list.
const ACTIVE = "cutsheet.activeJournal";
export function rememberProject(id: string) {
  try { sessionStorage.setItem(ACTIVE, id); } catch { /* optional */ }
}

export function lastProject(projects: Project[]) {
  try {
    const id = sessionStorage.getItem(ACTIVE);
    return projects.find((p) => p.id === id) ?? projects[0];
  } catch {
    return projects[0];
  }
}

export const saveAsset = async (asset: Asset): Promise<void> => {
  await (await db()).add("assets", asset);
};

export const loadAssets = async (): Promise<Asset[]> =>
  (await (await db()).getAll("assets")).sort((a, b) => (a.trayOrder ?? 0) - (b.trayOrder ?? 0));

// Thumbnail calculations can complete after another tab removed this photo.
export async function updateAsset(asset: Asset) {
  const tx = (await db()).transaction("assets", "readwrite");
  if (await tx.store.getKey(asset.id)) await tx.store.put(asset);
  await tx.done;
}
