import { templateById } from "../data/templates";
import { DEFAULT_SETTINGS } from "../types";
import type { Asset, Project } from "../types";
import { readImageMeta } from "./photoImport";
import { fillCrop } from "./geometry";

const photos = [
  "Positano", "Lemon yellow car", "Striped parasols", "Lunch", "Afternoon swim",
  "Morning coffee", "Gelato", "Lemons", "Cathedral", "Blue door", "Scooter", "Harbour lights",
];

/** Original, generated sample art. Never mix it into the saved photo tray. */
export async function sampleJournal(signal: AbortSignal, weekend = false) {
  const names = weekend ? ["Parasols", "Fishing boat", "Lemons", "Positano"] : photos;
  const layouts = weekend ? ["a5__coast", "a5__postcard"] :
    ["std-hero", "std-filmstrip-4", "std-6-grid", "std-hero"];
  const assets: Asset[] = await Promise.all(names.map(async (name, index) => {
    const res = await fetch(`/studio/${weekend ? "weekend" : "amalfi"}-${index + 1}.jpg`, { signal });
    if (!res.ok) throw new Error("Couldn’t open the sample photos. Try again when online.");
    const blob = await res.blob();
    const day = index === 0 ? 12 : index < 5 ? 13 : index < 11 ? 14 : 15;
    return {
      id: `sample-${index}`, name, type: blob.type, blob, ...await readImageMeta(blob),
      takenAt: new Date(2026, 5, day, 9, index * 4).getTime(),
      timeSource: "file" as const,
    };
  }));
  let next = 0;
  const project: Project = {
    name: weekend ? "Amalfi weekend" : "Amalfi Coast",
    id: "sample",
    formatId: weekend ? "a5" : "standard-tn",
    updatedAt: Date.now(),
    settings: { ...DEFAULT_SETTINGS, idLabels: false },
    spreads: layouts.map((templateId, i) => ({
      id: `page-${i}`,
      templateId,
      placements: templateById(templateId)!.slots.map((slot) => {
        const asset = assets[next++];
        return {
          slotId: slot.id, assetId: asset.id, rotation: 0, copies: 1, straighten_deg: 0,
          crop: fillCrop({
            iw: asset.w_px, ih: asset.h_px, aspect: slot.w_mm / slot.h_mm, straighten_deg: 0,
          }),
        };
      }),
    })),
  };
  return { project, assets };
}
