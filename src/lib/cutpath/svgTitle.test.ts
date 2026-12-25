import { DOMParser } from "@xmldom/xmldom";
import { describe, expect, it, vi } from "vitest";
import { toCricutSvg, toSvg } from "./exportPath";

/** A product name with every character XML cares about. */
vi.mock("../app", () => ({ APP_NAME: `Cut & <Paste> "It's"`, APP_SLUG: "cut-paste" }));

const input = {
  polys: [{ outer: [{ x: 0, y: 0 }, { x: 48, y: 0 }, { x: 48, y: 31.5 }], holes: [] }],
  w_mm: 48,
  h_mm: 31.5,
  name: "fox & <friends>",
};

/** Throws on anything that is not well-formed XML. */
const parse = (svg: string) => {
  const root = new DOMParser({
    onError: (_level, message) => {
      throw new Error(message);
    },
  }).parseFromString(svg, "image/svg+xml").documentElement;
  if (!root) throw new Error("no root element");
  return root;
};

const titleOf = (svg: string) => parse(svg).getElementsByTagName("title")[0].textContent;

describe("names with XML characters in them", () => {
  it("survive the SVG export, along with its size", () => {
    const svg = toSvg(input);
    expect(titleOf(svg)).toBe(`fox & <friends> — Cut & <Paste> "It's" cut path`);
    const root = parse(svg);
    expect(root.getAttribute("width")).toBe("48mm");
    expect(root.getAttribute("height")).toBe("31.5mm");
    expect(root.getAttribute("viewBox")).toBe("0 0 48 31.5");
  });

  it("survive the Cricut export", () => {
    expect(titleOf(toCricutSvg(input))).toBe("fox & <friends> — cut lines, 48 x 31.5 mm");
  });
});
