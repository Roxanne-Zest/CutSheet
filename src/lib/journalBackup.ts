import { formatById, templateById } from "../data/templates";
import type { Asset, OutputSettings, Placement, Project, Spread } from "../types";
import { insertJournalCopy } from "./db";
import { uid } from "./id";
import { JOURNAL_PAPERS } from "./journalPaper";

// Both .snipplace and .littlerule use the same v1 format. The header stores
// the magic, version, big-endian manifest byte count and SHA-256 of the UTF-8
// manifest. The manifest and original files follow in manifest order.
// Checksums catch file damage. Treat even a matching manifest as untrusted.
const magic = "LR-JOURNAL";
const headerSize = magic.length + 1 + 4 + 32;
const maxManifest = 8 * 1024 * 1024;
const maxPhoto = 128 * 1024 * 1024;
const maxPhotos = 5000;

type Photo = Pick<Asset, "id" | "name" | "type" | "w_px" | "h_px" | "takenAt" | "timeSource"
  | "thumb" | "sharpness" | "contrast"> & { size: number; checksum: string };

type Journal = Pick<Project, "name" | "formatId" | "spreads" | "settings" | "justAddedIds">;

function check(condition: unknown): asserts condition {
  if (!condition) throw new Error("Invalid journal data");
}

const record = (value: unknown) => value !== null && typeof value === "object" && !Array.isArray(value);
const identifier = (id: string) => typeof id === "string" && id.length > 0 && id.length <= 128;
const between = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max;

async function digest(file: Blob) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
}

async function checksum(file: Blob) {
  return Array.from(await digest(file), (n) => n.toString(16).padStart(2, "0")).join("");
}

function settingsOf(settings: OutputSettings): OutputSettings {
  const { paperSize, gap_mm, allowRotate, cropMarks, idLabels, shapeGuides, bleed_mm, cornerStyle } = settings;
  check(paperSize === undefined || JOURNAL_PAPERS.some((paper) => paper.id === paperSize));
  check([0, 1, 2, 3].includes(gap_mm) && [0, 0.3].includes(bleed_mm));
  check([allowRotate, cropMarks, idLabels, shapeGuides].every((flag) => typeof flag === "boolean"));
  check(cornerStyle === "square" || cornerStyle === "rounded");
  return { paperSize: paperSize ?? "a4", gap_mm, allowRotate, cropMarks, idLabels, shapeGuides, bleed_mm, cornerStyle };
}

function placementOf(photo: Placement, assetId: string): Placement {
  const { slotId, rotation, copies, straighten_deg, shape, crop } = photo;
  check([0, 90, 180, 270].includes(rotation) && [1, 2, 3, 4].includes(copies));
  check(between(straighten_deg, -15, 15));
  check(shape == null || ["rect", "rounded", "circle", "arch"].includes(shape));
  const { x, y, w, h } = crop;
  // The centre stays inside the image. A long thin crop may project slightly
  // outside it before straightening, even though its rotated corners fit.
  check(between(w, 1e-9, 1.04) && between(h, 1e-9, 1.04));
  check(between(x + w / 2, 0, 1) && between(y + h / 2, 0, 1));
  const pad = straighten_deg ? 0.02 : 1e-7;
  check(x >= -pad && y >= -pad && x + w <= 1 + pad && y + h <= 1 + pad);
  const result: Placement = { slotId, assetId, rotation, copies, straighten_deg, crop: { x, y, w, h } };
  if (Object.hasOwn(photo, "shape")) result.shape = shape ?? undefined;
  return result;
}

// Only copy fields used by the editor. In particular, frame overrides cannot
// supply slot IDs, angles, heights or other properties that alter the template.
function journalOf(journal: Journal, ids: Map<string, string>, restoring: boolean): Journal {
  const format = formatById(journal.formatId);
  check(format && typeof journal.name === "string" && journal.name.length <= 60);
  check(Array.isArray(journal.spreads) && journal.spreads.length <= 5000);
  const referenced = new Set<string>();
  const link = (id: string) => {
    const mapped = ids.get(id);
    check(mapped);
    referenced.add(id);
    return mapped;
  };
  const pages = new Set<string>();
  const spreads = journal.spreads.map((page): Spread => {
    const template = templateById(page.templateId);
    check(template && template.formatId === format.id && identifier(page.id) && !pages.has(page.id));
    pages.add(page.id);
    const slots = new Set(template.slots.map((s) => s.id));
    const frames: Spread["frames"] = {};
    if (page.frames !== undefined) {
      check(record(page.frames));
      for (const [slot, frame] of Object.entries(page.frames)) {
        const { x_mm, w_mm } = frame;
        check(slots.has(slot) && between(x_mm, 0, format.page_w_mm) &&
          between(w_mm, 5, format.page_w_mm) && x_mm + w_mm <= format.page_w_mm + 0.01);
        frames[slot] = { x_mm, w_mm };
      }
    }
    check(Array.isArray(page.placements) && page.placements.length <= slots.size);
    const placements = page.placements.map((p) => {
      check(slots.delete(p.slotId));
      return placementOf(p, link(p.assetId));
    });
    return { id: restoring ? uid("spr") : page.id, templateId: template.id, placements,
      ...(Object.keys(frames).length ? { frames } : {}) };
  });
  const batch = journal.justAddedIds;
  check(batch === undefined || (Array.isArray(batch) && batch.length <= ids.size && new Set(batch).size === batch.length));
  const justAddedIds = batch?.map(link);
  check(referenced.size === ids.size);
  return { name: journal.name, formatId: format.id, spreads, settings: settingsOf(journal.settings), justAddedIds };
}

function metadata(a: Asset | Photo) {
  const { name, type, w_px, h_px, timeSource, takenAt, thumb, sharpness, contrast } = a;
  check(typeof name === "string" && name.length <= 1024 && typeof type === "string" && /^image\/[a-z0-9.+-]{1,64}$/i.test(type));
  check([w_px, h_px].every((n) => Number.isSafeInteger(n) && n > 0) && w_px * h_px <= 200_000_000);
  check(timeSource === undefined || timeSource === "file" || timeSource === "exif");
  check(takenAt === undefined || (Number.isSafeInteger(takenAt) && Number.isFinite(new Date(takenAt).getTime())));
  check(thumb === undefined || (typeof thumb === "string" && /^[a-f0-9]{128}$/i.test(thumb)));
  check((sharpness === undefined || Number.isFinite(sharpness)) && (contrast === undefined || Number.isFinite(contrast)));
  return { name, type, w_px, h_px, takenAt, timeSource, thumb, sharpness, contrast };
}

export async function createJournalBackup(project: Project, assets: Asset[]): Promise<Blob> {
  const used = new Set(project.spreads.flatMap((page) => page.placements.map((p) => p.assetId)));
  const batch = new Set(project.justAddedIds);
  // The tray is shared across journals. Never leak unrelated originals.
  const selected = assets.filter((a) => used.has(a.id) || batch.has(a.id));
  const ids = new Map(selected.map((a) => [a.id, a.id]));
  if ([...used].some((id) => !ids.has(id))) {
    throw new Error("A photo used on a page is missing. Restore or replace it before backing up.");
  }
  if (selected.length > maxPhotos || selected.some((a) => a.blob.size > maxPhoto)) {
    throw new Error("A backup can hold up to 5,000 photos of up to 128 MB each.");
  }
  try {
    check(ids.size === selected.length);
    // Another journal may already have removed an unplaced import.
    const journal = journalOf({ ...project, justAddedIds: project.justAddedIds?.filter((id) => ids.has(id)) }, ids, false);
    const photos: Photo[] = [];
    for (const a of selected) {
      check(identifier(a.id) && a.blob.size > 0);
      photos.push({ id: a.id, ...metadata(a), size: a.blob.size, checksum: await checksum(a.blob) });
    }
    // Preserve explicit 'no shape override' as in tab-local checkpoints.
    const manifest = new Blob([JSON.stringify({ journal, photos },
      (key, value) => key === "shape" && value === undefined ? null : value)]);
    check(manifest.size <= maxManifest);
    const header = new Uint8Array(headerSize);
    header.set(new TextEncoder().encode(magic));
    header[magic.length] = 1;
    new DataView(header.buffer).setUint32(magic.length + 1, manifest.size);
    header.set(await digest(manifest), headerSize - 32);
    return new Blob([header, manifest, ...selected.map((a) => a.blob)], { type: "application/octet-stream" });
  } catch {
    throw new Error("Couldn’t back up this journal. Check that the originals are available and try again.");
  }
}

async function unpack(file: Blob) {
  const header = new Uint8Array(await file.slice(0, headerSize).arrayBuffer());
  const decoder = new TextDecoder("utf-8", { fatal: true });
  check(header.length === headerSize && decoder.decode(header.subarray(0, magic.length)) === magic && header[magic.length] === 1);
  const length = new DataView(header.buffer).getUint32(magic.length + 1);
  let offset = headerSize + length;
  check(length <= maxManifest && offset <= file.size);
  const manifest = file.slice(headerSize, offset);
  check((await digest(manifest)).every((n, i) => n === header[headerSize - 32 + i]));
  const { journal, photos }: { journal: Journal; photos: Photo[] } = JSON.parse(decoder.decode(await manifest.arrayBuffer()));
  check(Array.isArray(photos) && photos.length <= maxPhotos);
  const ids = new Map<string, string>();
  const assets: Asset[] = photos.map((photo) => {
    check(identifier(photo.id) && !ids.has(photo.id) && Number.isSafeInteger(photo.size) &&
      between(photo.size, 1, maxPhoto) && offset + photo.size <= file.size);
    const id = uid("ast");
    ids.set(photo.id, id);
    const data = metadata(photo);
    const blob = file.slice(offset, offset + photo.size, data.type);
    offset += photo.size;
    return { id, ...data, blob };
  });
  check(offset === file.size);
  const copy = journalOf(journal, ids, true);
  // Decode one photo at a time. No IndexedDB writes until all checks pass.
  for (const [index, asset] of assets.entries()) {
    check(await checksum(asset.blob) === photos[index].checksum);
    const bitmap = await createImageBitmap(asset.blob);
    try {
      check(bitmap.width === asset.w_px && bitmap.height === asset.h_px);
    } finally {
      bitmap.close();
    }
  }
  const name = (copy.name || "My journal").slice(0, 49) + " (restored)";
  return { project: { ...copy, id: uid("prj"), name, updatedAt: 0 }, assets };
}

export async function restoreJournalBackup(file: Blob): Promise<Project> {
  const { project, assets } = await unpack(file).catch(() => {
    throw new Error("Couldn’t read this journal backup. Check the file is complete and was made with a supported version of the app.");
  });
  try {
    return await insertJournalCopy(project, assets);
  } catch {
    throw new Error("Couldn’t save a restored copy. Check available browser storage and try again. Your existing journals are unchanged.");
  }
}
