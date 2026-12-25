/**
 * Write src/data/licences.json: the licence of everything the build ships.
 *
 *   npm run licences     (after any change to dependencies)
 *
 * Optional packages are left out: pdfjs-dist's are Node-only canvas binaries
 * that never reach the browser.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const saved = (file) => readFileSync(join(root, "scripts/licences", file), "utf8").trim();

/** Packages published without a licence file, or carrying code with its own notice. */
const TEXT = {
  "clipper-lib": () => `Copyright Angus Johnson 2010-2017\nJavaScript translation by Timo\n\n${saved("boost-1.0.txt")}`,
  "pdf-lib": (own) =>
    `${own}\n\nIncludes code from pdfkit, Copyright (c) 2014 Devon Govett, and base64-arraybuffer, Copyright (c) 2012 Niklas von Hertzen, both under the MIT licence above.`,
};

/** Code compiled into a package above, so npm does not know about it. */
const EMBEDDED = [
  { name: "jsbn", version: "in clipper-lib", licence: "MIT-style", text: saved("jsbn.txt") },
  { name: "OpenJPEG", version: "in pdfjs-dist", licence: "BSD-2-Clause", text: saved("openjpeg.txt") },
];

const ownText = (dir) =>
  readdirSync(dir)
    .filter((f) => /^(licen[cs]e|copying|notice|copyrightnotice)/i.test(f))
    .map((f) => readFileSync(join(dir, f), "utf8").trim())
    .join("\n\n");

const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8")).packages;
const list = Object.entries(lock)
  .filter(([path, p]) => path && !p.dev && !p.optional)
  .map(([path, p]) => {
    const name = path.split("node_modules/").pop();
    const own = ownText(join(root, path));
    const text = TEXT[name]?.(own) ?? own;
    if (!text) throw new Error(`${name} has no licence file. Add its text to scripts/licences.`);
    return { name, version: p.version, licence: p.license, text };
  });

const all = [...list, ...EMBEDDED].sort((a, b) => a.name.localeCompare(b.name, "en"));
writeFileSync(join(root, "src/data/licences.json"), `${JSON.stringify(all, null, 2)}\n`);
console.log(`${all.length} licences written`);
