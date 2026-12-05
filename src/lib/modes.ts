/**
 * The four tools, in the order they are offered.
 *
 * This lives here rather than in App because the guided tour walks the same
 * four and must not keep its own copy of the list: a tool added to one and not
 * the other is a tour that silently skips it.
 */

export type AppMode = "card" | "sizer" | "cutpath" | "journal";

export type ModeInfo = { id: AppMode; label: string; tagline: string };

export const MODES: ModeInfo[] = [
  {
    id: "card",
    label: "Reference card",
    tagline: "Print one page of known sizes and find out if your printer scales.",
  },
  {
    id: "sizer",
    label: "Sheet sizer",
    tagline: "Measure one sticker, print the whole sheet at the right physical size.",
  },
  {
    id: "cutpath",
    label: "Cut path",
    tagline:
      "Throw away a sticker's painted-on border and build a real vector cut path.",
  },
  {
    id: "journal",
    label: "Journal",
    tagline: "Pick a template, drop photos in, print at 100%, guillotine, journal.",
  },
];

export const modeInfo = (id: AppMode): ModeInfo =>
  MODES.find((m) => m.id === id) ?? MODES[MODES.length - 1];

export const isMode = (v: unknown): v is AppMode =>
  typeof v === "string" && MODES.some((m) => m.id === v);
