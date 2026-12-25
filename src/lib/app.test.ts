import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_SLUG } from "./app";
import licences from "../data/licences.json";

const root = join(import.meta.dirname, "../..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("the product name", () => {
  it("is written down only in app.ts", () => {
    const files = readdirSync(join(root, "src"), { recursive: true, encoding: "utf8" })
      .filter((f) => /\.(tsx?|css)$/.test(f) && !/app(\.test)?\.ts$/.test(f))
      .map((f) => join("src", f));
    const offenders = [...files, "index.html"].filter((f) =>
      /Cut ?Sheet|cut-sheet/.test(read(f)),
    );
    expect(files.length).toBeGreaterThan(50);
    expect(offenders).toEqual([]);
  });

  it("matches package.json", () => {
    expect(JSON.parse(read("package.json")).name).toBe(APP_SLUG);
  });
});

describe("saved work", () => {
  it("stays under the storage names it has always had", () => {
    expect(read("src/lib/db.ts")).toContain('>("cutsheet", 1,');
    expect(read("src/App.tsx")).toContain('"cutsheet.mode"');
    expect(read("src/lib/tour.ts")).toContain('"cutsheet.tour.seen"');
  });
});

describe("the licence list", () => {
  it("covers every shipped package at its locked version", () => {
    type Locked = { version: string; dev?: boolean; optional?: boolean };
    const lock = JSON.parse(read("package-lock.json")).packages as Record<string, Locked>;
    const shipped = Object.entries(lock)
      .filter(([path, p]) => path && !p.dev && !p.optional)
      .map(([path, p]) => `${path.split("node_modules/").pop()} ${p.version}`);
    const listed = licences.map((l) => `${l.name} ${l.version}`);
    // Out of date? Run `npm run licences`.
    expect(listed).toEqual(expect.arrayContaining(shipped));
    expect(licences.every((l) => l.text.length > 100)).toBe(true);
  });
});
