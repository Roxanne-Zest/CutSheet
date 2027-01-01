import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type Asset, type Project } from "../types";
import { insertJournalCopy } from "./db";
import { createJournalBackup, restoreJournalBackup } from "./journalBackup";

vi.mock("./db", () => ({ insertJournalCopy: vi.fn() }));
const insert = vi.mocked(insertJournalCopy);

const photo = (id: string): Asset => ({
  id, name: id + ".png", w_px: 1600, h_px: 1200, type: "image/png",
  takenAt: 1234, timeSource: "file", blob: new Blob([id], { type: "image/png" }),
});

const original: Project = {
  id: "saved", name: "Amalfi 🍋", formatId: "passport-tn", updatedAt: 50,
  settings: { ...DEFAULT_SETTINGS, paperSize: "7x5", bleed_mm: 0.3, gap_mm: 3 },
  spreads: [{
    id: "one", templateId: "pp-2-stack", frames: { S1: { x_mm: 12, w_mm: 60 } },
    placements: [
      { assetId: "a", slotId: "S1", copies: 2, rotation: 90, straighten_deg: 1.5,
        crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.4 }, shape: "arch" },
      { assetId: "a", slotId: "S2", copies: 1, rotation: 0, straighten_deg: 0,
        crop: { x: 0, y: 0, w: 1, h: 1 }, shape: undefined },
    ],
  }],
  justAddedIds: ["b", "a"], lastExport: { signature: "oldReceipt", first: 1, last: 3 },
};
const tray = [photo("a"), photo("other-journal"), photo("b")];
const backup = () => createJournalBackup(original, tray);

// Recalculate the digest to exercise input validation independently of damage detection.
async function tamper(file: Blob, change: (p: Project) => void) {
  const header = new Uint8Array(await file.slice(0, 47).arrayBuffer());
  const size = new DataView(header.buffer);
  const start = header.length + size.getUint32(11);
  const content = JSON.parse(await file.slice(header.length, start).text());
  change(content.journal);
  const data = new Blob([JSON.stringify(content)]);
  size.setUint32(11, data.size);
  header.set(new Uint8Array(await crypto.subtle.digest("SHA-256", await data.arrayBuffer())), 15);
  return new Blob([header, data, file.slice(start)]);
}

describe("local journal backups", () => {
  beforeEach(() => {
    insert.mockReset().mockImplementation(async (project) => ({ ...project, updatedAt: 123 }));
    vi.stubGlobal("createImageBitmap", async () => ({ width: 1600, height: 1200, close() {} }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("keeps crops, frames and Just added, excludes unrelated originals and makes each import independent", async () => {
    const file = await backup();
    expect(await file.text()).not.toMatch(/other-journal|oldReceipt/);
    const copy = await restoreJournalBackup(file);
    expect(copy.id).not.toBe(original.id);
    expect(copy.updatedAt).toBe(123);
    expect(copy.name).toBe("Amalfi 🍋 (restored)");
    expect(copy.settings).toEqual(original.settings);
    expect(copy.lastExport).toBeUndefined();
    const [, photos] = insert.mock.calls[0];
    expect(photos).toHaveLength(2);
    expect(await Promise.all(photos.map((a) => a.blob.text()))).toEqual(["a", "b"]);
    expect(photos[0]).toMatchObject({ name: "a.png", takenAt: 1234, timeSource: "file" });
    expect(photos[0].blob.type).toBe("image/png");
    expect(copy.justAddedIds).toEqual([photos[1].id, photos[0].id]);
    const page = copy.spreads[0];
    expect(page.id).not.toBe(original.spreads[0].id);
    expect(page.frames).toEqual(original.spreads[0].frames);
    expect(page.placements).toStrictEqual(original.spreads[0].placements.map((p) => ({ ...p, assetId: photos[0].id })));
    const second = await restoreJournalBackup(file);
    expect(second.id).not.toBe(copy.id);
    expect(second.spreads[0].placements[0].assetId).not.toBe(photos[0].id);
    expect(original.spreads[0].placements[0].assetId).toBe("a");
  });

  it("keeps legacy paper at A4 and can restore a layout with no photos", async () => {
    const copy = await restoreJournalBackup(await createJournalBackup({
      ...original, justAddedIds: undefined, spreads: [{ ...original.spreads[0], placements: [] }],
      settings: { ...DEFAULT_SETTINGS, paperSize: undefined },
    }, tray));
    expect(copy.settings.paperSize).toBe("a4");
    expect(insert.mock.calls[0][1]).toEqual([]);
  });

  it("rejects a missing placed photo, but skips a deleted unplaced import", async () => {
    await expect(createJournalBackup(original, [photo("b")])).rejects.toThrow(/missing/);
    const copy = await restoreJournalBackup(await createJournalBackup(original, [photo("a")]));
    expect(copy.justAddedIds).toEqual([copy.spreads[0].placements[0].assetId]);
  });

  it("rejects unknown, truncated, appended and damaged files before writing", async () => {
    const file = await backup();
    for (const bad of [new Blob(["wrong"]), file.slice(0, -1), new Blob([file, "x"]),
      new Blob([file.slice(0, -1), "z"]), new Blob([file.slice(0, 10), "2", file.slice(11)])]) {
      await expect(restoreJournalBackup(bad)).rejects.toThrow(/backup/);
    }
    expect(insert).not.toHaveBeenCalled();
  });

  it("rejects forged page, frame, crop, photo and settings metadata", async () => {
    const file = await backup();
    const edits: ((p: Project) => void)[] = [
      (p) => { p.formatId = "a5"; },
      (p) => { p.spreads[0].placements[1].slotId = "S1"; },
      (p) => { p.spreads[0].placements[0].assetId = "unknown"; },
      (p) => { p.spreads[0].placements[0].crop.w = 0; },
      (p) => { p.spreads[0].frames!.S1.w_mm = 400; },
      (p) => { p.settings.bleed_mm = -1; },
    ];
    for (const change of edits) await expect(restoreJournalBackup(await tamper(file, change))).rejects.toThrow(/backup/);
    expect(insert).not.toHaveBeenCalled();
  });

  it("rejects undecodable photos and reports a failed storage transaction", async () => {
    const file = await backup();
    const bitmap = vi.fn().mockRejectedValueOnce(new Error("decode failed"));
    vi.stubGlobal("createImageBitmap", bitmap);
    await expect(restoreJournalBackup(file)).rejects.toThrow(/backup/);
    expect(insert).not.toHaveBeenCalled();
    bitmap.mockResolvedValue({ width: 1600, height: 1200, close() {} });
    insert.mockRejectedValueOnce(new Error("disk full"));
    await expect(restoreJournalBackup(file)).rejects.toThrow(/storage/);
  });
});
