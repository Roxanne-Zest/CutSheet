import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../types";
import type { Project, Spread } from "../types";
import { formatById, templatesForFormat } from "../data/templates";
import { bestTemplateFor } from "./autoLayout";
import { frameCrop, moveEdge, setFrame } from "./frames";
import { fillCrop, setZoom, zoomOf } from "./geometry";
import { buildPrintItems, printSignature, spreadTemplate } from "./printItems";

const format = formatById("a5")!;
const page = (templateId = "a5__framed-80"): Spread => ({
  id: "page", templateId, placements: [{
    slotId: "S1", rotation: 0, straighten_deg: 0, copies: 1, assetId: "photo",
    crop: { x: 0, y: 0, w: 1, h: 1 },
  }],
});
const signature = (spread: Spread) => {
  const project: Project = {
    id: "project", name: "test", spreads: [spread], updatedAt: 0, formatId: "a5", settings: DEFAULT_SETTINGS,
  };
  return printSignature(project, buildPrintItems(project));
};

describe("Journal frame width", () => {
  it("moves one edge at a time, stops at the page edge and keeps a usable minimum", () => {
    const spread = page();
    const slot = spreadTemplate(spread)!.slots[0];
    expect(moveEdge(spread, format, slot, "left", -3)).toEqual({ x_mm: 11.8, w_mm: 121.4 });
    expect(moveEdge(spread, format, slot, "right", 3)).toEqual({ x_mm: 14.8, w_mm: 121.4 });
    expect(moveEdge(spread, format, slot, "left", -999).x_mm).toBe(0);
    expect(moveEdge(spread, format, slot, "right", 999).w_mm).toBe(133.2);
    expect(moveEdge(spread, format, slot, "right", -999).w_mm).toBe(5);
  });

  it("protects neighbouring photos, washi and sticker spaces", () => {
    for (const id of ["a5-4-grid", "a5__washi-12", "a5__stickers"]) {
      const spread = page(id);
      const layout = spreadTemplate(spread)!;
      const frame = moveEdge(spread, format, layout.slots[0], "right", 100);
      const neighbour = layout.guides?.[0] ?? layout.slots[1];
      expect(frame.x_mm + frame.w_mm).toBeCloseTo(neighbour.x_mm, 5);
    }
  });

  it("invalidates the old cut guide even for a position-only edit and restores the original on reset", () => {
    const spread = page();
    const widened = setFrame(spread, "S1", { x_mm: 10, w_mm: 123.2 });
    const shifted = setFrame(widened, "S1", { x_mm: 9, w_mm: 123.2 });
    expect(signature(widened)).not.toBe(signature(spread));
    expect(signature(widened)).not.toBe(signature(shifted));
    expect(signature(setFrame(shifted, "S1"))).toBe(signature(spread));
    expect(spreadTemplate(spread)!.slots[0].w_mm).toBe(118.4);
    expect(spreadTemplate(shifted)!.slots[0].w_mm).toBe(123.2);
  });

  it("keeps the zoom and subject centred without stretching a straightened image", () => {
    const ctx = { iw: 1600, ih: 1200, aspect: 0.7, straighten_deg: 8 };
    const crop = setZoom(fillCrop(ctx), ctx, 1.4);
    const wider = frameCrop(crop, ctx, 1.2);
    expect(zoomOf(wider, { ...ctx, aspect: 1.2 })).toBeCloseTo(1.4);
    expect(wider.w * ctx.iw / (wider.h * ctx.ih)).toBeCloseTo(1.2);
    expect(wider.x + wider.w / 2).toBeCloseTo(0.5);
    expect(wider.y + wider.h / 2).toBeCloseTo(0.5);
  });

  it("leaves the optional layouts out of automatic trip planning", () => {
    const manual = templatesForFormat("a5").filter((t) => t.manualOnly);
    for (const t of manual) {
      const photos = t.slots.map((s) => ({ id: s.id, name: s.id, w_px: 100 * s.w_mm, h_px: 100 * s.h_mm }));
      expect(bestTemplateFor(photos, manual)).toBeNull();
    }
  });
});
