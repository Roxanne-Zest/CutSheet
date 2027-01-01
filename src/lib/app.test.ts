import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_NAME, APP_SLUG } from "./app";
import licences from "../data/licences.json";

const root = join(import.meta.dirname, "../..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

/** Where saved work lives. These are not the product name and never change. */
const STORAGE = {
  "src/lib/db.ts": 'openDB<AppDB>("cutsheet", 1,',
  "src/App.tsx": 'const STORAGE_KEY = "cutsheet.mode";',
  "src/lib/tour.ts": 'const SEEN_KEY = "cutsheet.tour.seen";',
};

const OLD_NAME = /Cut ?Sheet|cut-sheet|Little ?Rule|little-rule/;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Is this name, run together or not, or its slug as a string, in the text? */
const mentions = (text: string, name: string, slug: string): boolean => {
  const names = [name, name.replaceAll(" ", "")].map(escape).join("|");
  return (
    OLD_NAME.test(text) ||
    new RegExp(`(?<!\\w)(${names})(?!\\w)`).test(text) ||
    new RegExp(`(["'\`])${escape(slug)}\\1`).test(text)
  );
};

describe("the product name", () => {
  it("is written down only in app.ts", () => {
    const files = readdirSync(join(root, "src"), { recursive: true, encoding: "utf8" })
      .map((f) => join("src", f))
      .filter((f) => /\.(tsx?|css)$/.test(f))
      .filter((f) => f !== "src/lib/app.ts" && f !== "src/lib/app.test.ts");
    expect(files.length).toBeGreaterThan(50);

    const withoutStorage = (f: string) =>
      read(f).replace(STORAGE[f as keyof typeof STORAGE] ?? "", "");
    const offenders = [...files, "index.html"].filter((f) =>
      mentions(withoutStorage(f), APP_NAME, APP_SLUG),
    );
    expect(offenders).toEqual([]);
  });

  it("would be caught as a duplicate after a rename too", () => {
    const found = (text: string) => mentions(text, "True Size", "true-size");
    expect(found('setTitle("True Size")')).toBe(true);
    expect(found("Everything in TrueSize is a size you set")).toBe(true);
    expect(found('name || "true-size"')).toBe(true);
    expect(found('setTitle("Cut Sheet")')).toBe(true);
    expect(found("drawn at true size")).toBe(false);
  });

  it("matches package.json and both names in package-lock.json", () => {
    const lock = JSON.parse(read("package-lock.json"));
    expect(JSON.parse(read("package.json")).name).toBe(APP_SLUG);
    expect(lock.name).toBe(APP_SLUG);
    expect(lock.packages[""].name).toBe(APP_SLUG);
  });
});

describe("saved work", () => {
  it.each(Object.entries(STORAGE))("keeps its storage name in %s", (file, line) => {
    expect(read(file)).toContain(line);
  });
});

describe("the licence list", () => {
  const textOf = (name: string) => licences.find((l) => l.name === name)?.text ?? "";

  // Out of date? Run `npm run licences`.
  it("is exactly what the generator writes", () => {
    const script = join(root, "scripts/licences.mjs");
    const fresh = execFileSync(process.execPath, [script, "--print"], { encoding: "utf8" });
    expect(licences).toEqual(JSON.parse(fresh));
  });

  it("covers every shipped package at its locked version", () => {
    type Locked = { version: string; dev?: boolean; optional?: boolean };
    const lock = JSON.parse(read("package-lock.json")).packages as Record<string, Locked>;
    const shipped = Object.entries(lock)
      .filter(([path, p]) => path && !p.dev && !p.optional)
      .map(([path, p]) => `${path.split("node_modules/").pop()} ${p.version}`);
    expect(licences.map((l) => `${l.name} ${l.version}`)).toEqual(
      expect.arrayContaining(shipped),
    );
  });

  it("covers code compiled into other packages", () => {
    expect(textOf("jsbn")).toContain("IN NO EVENT SHALL TOM WU BE LIABLE");
    expect(textOf("OpenJPEG")).toContain("Universite catholique de Louvain");
    expect(textOf("OpenJPEG")).toContain("Redistributions in binary form must reproduce");
  });

  it("gives both of pako's notices", () => {
    expect(textOf("pako")).toContain("Permission is hereby granted, free of charge");
    expect(textOf("pako")).toContain("Jean-loup Gailly and Mark Adler");
    expect(textOf("pako")).toContain("This notice may not be removed or altered");
  });
});
