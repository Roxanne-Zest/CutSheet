import { describe, expect, it } from "vitest";
import { templatesForFormat } from "../data/templates";
import { arrangeTrip, DEFAULT_ARRANGE, orderForTrip, type TripPhoto } from "./autoLayout";

const photo = (id: string, day: number, second: number): TripPhoto => ({
  id, name: `IMG_${id}.jpg`, w_px: 3200, h_px: 2400,
  takenAt: new Date(2026, 5, day, 12, 0, second).getTime(), timeSource: "exif",
  thumb: "4f".repeat(64), contrast: 32, sharpness: 0.1,
});
const photos = [photo("10", 2, 0), photo("3", 1, 0), photo("2", 1, 1), photo("4", 3, 0)];
const templates = templatesForFormat("a5");
const orderedIds = ["4", "3", "unknown", "4"];

describe("choosing a collection order", () => {
  it("preserves the date, day-break and burst defaults", () => {
    const report = arrangeTrip(photos, templates, { ...DEFAULT_ARRANGE, orderedIds });
    expect(report.ordering).toBe("capture time");
    expect(report.spreads.map((s) => s.photoIds)).toEqual([["3"], ["10"], ["4"]]);
    expect(report.skipped.map((p) => p.id)).toEqual(["2"]);
  });

  it("reads each journal photo once and appends unplaced photos in tray order", () => {
    const report = arrangeTrip(photos, templates, {
      ...DEFAULT_ARRANGE, orderedIds, order: "keep", maxPerSpread: 1,
    });
    expect(report.ordering).toBe("current order");
    expect(report.spreads.map((s) => s.photoIds)).toEqual([["4"], ["3"], ["10"], ["2"]]);
    expect(report.spreads.every((s) => s.brokenBy !== "day")).toBe(true);
    expect(report.skipped).toHaveLength(0);
  });

  it("reverses the whole collection without changing the tray or journal", () => {
    const report = arrangeTrip(photos, templates, { ...DEFAULT_ARRANGE, orderedIds, order: "reverse" });
    expect(report.ordering).toBe("reverse order");
    expect(report.spreads.flatMap((s) => s.photoIds)).toEqual(["2", "10", "3", "4"]);
    expect(photos.map((p) => p.id)).toEqual(["10", "3", "2", "4"]);
    expect(orderedIds).toEqual(["4", "3", "unknown", "4"]);
  });

  it("uses natural file names even when capture times and placements disagree", () => {
    const report = arrangeTrip(photos, templates, { ...DEFAULT_ARRANGE, orderedIds, order: "name" });
    expect(report.ordering).toBe("file name");
    expect(report.spreads.flatMap((s) => s.photoIds)).toEqual(["2", "3", "4", "10"]);
    expect(report.skipped).toHaveLength(0);
  });

  it("does not bring already placed photos back into a new photos selection", () => {
    const unplaced = photos.filter((p) => !orderedIds.includes(p.id));
    expect(orderForTrip(unplaced, { order: "keep", orderedIds })).toEqual(unplaced);
    expect(orderForTrip(unplaced, { order: "reverse", orderedIds })).toEqual([...unplaced].reverse());
  });
});
