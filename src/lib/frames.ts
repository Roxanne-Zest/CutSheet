import type { Crop, FrameWidth, JournalFormat, Slot, Spread } from "../types";
import { templateById } from "../data/templates";
import { normalizeCrop, setZoom, zoomOf } from "./geometry";
import type { CropContext } from "./geometry";
import { spreadTemplate } from "./printItems";
import { round } from "./units";

export type Edge = "left" | "right";

/** Positive distance moves the chosen edge right. The other edge stays fixed. */
export function moveEdge(spread: Spread, format: JournalFormat, slot: Slot, edge: Edge, distance: number): FrameWidth {
  const template = spreadTemplate(spread)!;
  let left = 0;
  let right = format.page_w_mm;
  const end = slot.x_mm + slot.w_mm;
  if (!template.tags.includes("collage")) {
    // Reserve neighbouring frames (including their reset positions) and tape.
    const base = templateById(spread.templateId)!;
    for (const box of [...template.slots, ...base.slots, ...(template.guides ?? [])]) {
      if ("id" in box && box.id === slot.id) continue;
      if (box.y_mm >= slot.y_mm + slot.h_mm || box.y_mm + box.h_mm <= slot.y_mm) continue;
      if (box.x_mm >= end - 0.001) right = Math.min(right, box.x_mm);
      if (box.x_mm + box.w_mm <= slot.x_mm + 0.001) left = Math.max(left, box.x_mm + box.w_mm);
    }
  } else if (slot.rotation_deg) {
    // Tilted layouts deliberately overlap. Allow for the corners that extend
    // beyond the frame and never increase an existing page overhang.
    const a = Math.abs(slot.rotation_deg) * Math.PI / 180;
    const inset = Math.sin(a) * slot.h_mm / 2;
    const space = Math.min(slot.y_mm, format.page_h_mm - slot.y_mm - slot.h_mm);
    const max = (2 * space + slot.h_mm * (1 - Math.cos(a))) / Math.sin(a);
    left = Math.max(inset, end - max);
    right = Math.min(right - inset, slot.x_mm + max);
  }
  const min = Math.min(5, slot.w_mm);
  const delta = edge === "left"
    ? Math.max(Math.min(0, left - slot.x_mm), Math.min(slot.w_mm - min, round(distance, 1)))
    : Math.min(Math.max(0, right - end), Math.max(min - slot.w_mm, round(distance, 1)));
  const x = edge === "left" ? slot.x_mm + delta : slot.x_mm;
  const w = edge === "left" ? slot.w_mm - delta : slot.w_mm + delta;
  return { x_mm: round(x, 2), w_mm: round(w, 2) };
}

/** Fit the new aspect around the current subject without accumulating zoom during a drag. */
export function frameCrop(crop: Crop, ctx: CropContext, aspect: number) {
  return setZoom(crop, { ...ctx, aspect }, zoomOf(crop, ctx));
}

/** A moved photo carries its previous frame's aspect in oriented pixel space.
 * Recover zoom there before fitting the new frame, even after a swap or reset. */
export function refitCrop(crop: Crop, ctx: CropContext): Crop {
  const aspect = (crop.w * ctx.iw) / (crop.h * ctx.ih);
  if (!Number.isFinite(aspect) || aspect <= 0 || Math.abs(ctx.aspect - aspect) < 1e-9) {
    return normalizeCrop(crop, ctx);
  }
  return frameCrop(crop, { ...ctx, aspect }, ctx.aspect);
}

export function setFrame(page: Spread, id: string, size?: FrameWidth): Spread {
  const original = templateById(page.templateId)?.slots.find((s) => s.id === id);
  if (!original) return page;
  const frames = { ...page.frames };
  if (size && (size.x_mm !== original.x_mm || size.w_mm !== original.w_mm)) frames[id] = size;
  else delete frames[id];
  return { ...page, frames: Object.keys(frames).length ? frames : undefined };
}
