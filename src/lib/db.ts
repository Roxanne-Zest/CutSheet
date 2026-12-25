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

export const saveProject = async (project: Project): Promise<void> => {
  await (await db()).put("projects", { ...project, updatedAt: Date.now() });
};

export const loadProjects = async (): Promise<Project[]> => {
  const all = await (await db()).getAll("projects");
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
};

export const loadProject = async (id: string): Promise<Project | undefined> =>
  (await db()).get("projects", id);

export const deleteProject = async (id: string): Promise<void> => {
  await (await db()).delete("projects", id);
};

export const saveAsset = async (asset: Asset): Promise<void> => {
  await (await db()).put("assets", asset);
};

export const loadAssets = async (): Promise<Asset[]> =>
  (await (await db()).getAll("assets")).sort((a, b) => (a.trayOrder ?? 0) - (b.trayOrder ?? 0));

// The tray is shared across projects. Do the check and the deletion together
// so clearing one journal cannot break a photo placed in another.
export const removeFromTray = async (ids: string[], currentId: string): Promise<Set<string>> => {
  const tx = (await db()).transaction(["projects", "assets"], "readwrite");
  const projects = await tx.objectStore("projects").getAll();
  const used = new Set(projects.filter((p) => p.id !== currentId)
    .flatMap((p) => p.spreads.flatMap((s) => s.placements.map((a) => a.assetId))));
  const store = tx.objectStore("assets");
  for (const id of ids) if (!used.has(id)) await store.delete(id);
  await tx.done;
  return new Set(ids.filter((id) => used.has(id)));
};

/** Drop photos nothing references any more. */
export const pruneAssets = async (keep: Set<string>): Promise<void> => {
  const database = await db();
  const tx = database.transaction("assets", "readwrite");
  for (const asset of await tx.store.getAll()) {
    if (!keep.has(asset.id)) await tx.store.delete(asset.id);
  }
  await tx.done;
};
