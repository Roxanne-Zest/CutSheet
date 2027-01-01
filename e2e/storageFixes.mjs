import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { TOUR_SEEN_KEY, openTools } from "./browser.mjs";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const rename = async (page, name) => {
  await button(page, "Project options").click();
  await page.getByLabel("Project name").fill(name);
  await button(page, "Done").click();
};
const saved = (page) => page.getByText("Saved in this browser", { exact: true }).waitFor();
const filled = (page) => page.locator(".jb-leaf .slot canvas").first().waitFor();

// Inspect the records independently of the editor. A stale tab can look fine
// until the next reload even when the underlying project has been overwritten.
const records = (page) => page.evaluate(async () => {
  const get = (request) => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const db = await get(indexedDB.open("cutsheet"));
  try {
    const tx = db.transaction(["projects", "assets"]);
    const [projects, photos] = await Promise.all([
      get(tx.objectStore("projects").getAll()),
      get(tx.objectStore("assets").getAllKeys()),
    ]);
    return { projects, photos };
  } finally {
    db.close();
  }
});

export async function checkStorageFixes(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  context.on("weberror", (e) => errors.push(e.error().message));
  await context.addInitScript(({ key, origin }) => {
    if (location.origin === origin) localStorage.setItem(key, "1");
  }, { key: TOUR_SEEN_KEY, origin: new URL(url).origin });
  const open = async () => {
    const page = await context.newPage();
    await page.goto(url);
    await openTools(page);
    await button(page, "Journal").click();
    await saved(page);
    return page;
  };
  try {
    const a = await open();
    await rename(a, "Original");
    await saved(a);
    const b = await open();
    assert.match(await button(b, "Project options").textContent(), /Original/);

    await button(a, "Layouts").click();
    await a.locator('.layouts button:has-text("Four grid")').click();
    await button(a, "Photos").click();
    await a.setInputFiles('input[type="file"]', fileURLToPath(new URL("../public/studio/amalfi-1.jpg", import.meta.url)));
    await a.locator(".chip").first().click();
    await a.locator(".jb-leaf .slot").first().click();
    await filled(a);
    await rename(a, "Newer version");
    await saved(a);
    const current = await records(a);
    assert.equal(current.projects.length, 1);
    assert.equal(current.projects[0].name, "Newer version");
    assert.equal(current.projects[0].spreads[0].placements.length, 1);

    await button(b, "Try the Amalfi Coast sample").click();
    await b.waitForSelector(".journal-book[data-sample] .jb-leaf .slot canvas");
    await button(b, "Back to my journal").click();
    await saved(b);
    await filled(b);
    assert.match(await button(b, "Project options").textContent(), /Newer version/);
    assert.deepEqual(await records(b), current, "untouched tab made no writes");
    console.log("ok    trying the sample in an older tab preserves newer journal edits");

    await rename(a, "Keep these edits");
    await saved(a);
    const winner = await records(a);
    await button(b, "Project options").click();
    await b.getByLabel("Project name").fill("Other edits");
    await button(b, "Try the Amalfi Coast sample").click();
    await button(b, "Save a copy").waitFor();
    assert.deepEqual(await records(a), winner, "stale save on switching to sample was rejected");
    // A reload cannot rebase stale edits onto a newer revision or discard them.
    await b.reload();
    await button(b, "Save a copy").waitFor();
    assert.match(await button(b, "Project options").textContent(), /Other edits/);
    assert.deepEqual(await records(b), winner, "restoring the stale draft preserved the winner");
    await button(b, "Save a copy").click();
    await b.getByText("Other edits (copy)", { exact: true }).waitFor();
    await saved(b);
    const both = await records(a);
    assert.equal(both.projects.length, 2);
    assert.deepEqual(both.projects.find((p) => p.id === winner.projects[0].id), winner.projects[0]);
    assert.deepEqual(both.projects.find((p) => p.name === "Other edits (copy)").spreads, current.projects[0].spreads);
    console.log("ok    conflicting edits can be kept as a separate copy without changing the original");

    await button(b, "Project options").click();
    await b.locator(".saved-journal").filter({ hasText: "Keep these edits" }).click();
    await filled(b);
    await rename(a, "Keep these photos");
    await saved(a);
    const beforeClear = await records(a);
    await button(b, "Photos").click();
    await button(b, "Clear photos").click();
    await button(b, "Remove all 1").click();
    await button(b, "Save a copy").waitFor();
    await filled(b);
    assert.deepEqual(await records(a), beforeClear, "stale clear preserved both project and photos");
    await b.reload({ waitUntil: "networkidle" });
    await filled(b);
    assert.match(await button(b, "Project options").textContent(), /Keep these photos/);
    assert.deepEqual(await records(b), beforeClear, "pagehide and reload preserved the saved revision");
    console.log("ok    a stale tab cannot clear the saved journal or its photos");

    // Reload inside the 400 ms autosave window, with no wait for IndexedDB.
    await rename(b, "Immediately reloaded");
    await b.reload();
    await saved(b);
    assert.match(await button(b, "Project options").textContent(), /Immediately reloaded/);
    await filled(b);
    await b.locator(".jb-leaf .slot canvas").first().click();
    await b.locator(".studio-inspector").getByRole("button", { name: "4", exact: true }).click();
    await b.reload();
    await saved(b);
    await filled(b);
    const after = await records(b);
    const restored = after.projects.find((p) => p.name === "Immediately reloaded");
    assert.equal(restored.spreads[0].placements[0].copies, 4, "restored the last copy count");
    assert.equal(after.projects.length, 2, "recovery did not duplicate the project");
    assert.equal(await b.evaluate(() => sessionStorage.getItem("cutsheet.pendingJournal")), null);
    assert.deepEqual(errors, []);
    console.log("ok    names and copy counts survive immediate reload without duplicate journals");

    // One of two placed photos is then removed by a different tab. The stale
    // tab's metadata backup must never resurrect the deleted image on reload.
    await button(b, "Photos").click();
    const [chooser] = await Promise.all([b.waitForEvent("filechooser"), button(b, "Add photos").click()]);
    await chooser.setFiles(fileURLToPath(new URL("../public/studio/amalfi-2.jpg", import.meta.url)));
    await b.locator(".chip").nth(1).click();
    await b.locator(".jb-leaf .slot").nth(1).click();
    await b.locator(".jb-leaf .slot canvas").nth(1).waitFor();
    await saved(b);
    const c = await open();
    await c.locator(".jb-leaf .slot canvas").nth(1).waitFor();
    await button(b, "Remove amalfi-2.jpg").click();
    await button(b, "Remove photo").click();
    await b.locator(".chip").nth(1).waitFor({ state: "detached" });
    await saved(b);
    const afterRemoval = await records(b);
    assert.equal(afterRemoval.photos.length, 1);
    await rename(c, "Surviving edits");
    await c.reload();
    await button(c, "Save a copy without missing photos").waitFor();
    assert.deepEqual(await records(c), afterRemoval, "the partial draft did not overwrite the winner");
    await button(c, "Save a copy without missing photos").click();
    await c.getByText("Surviving edits (copy)", { exact: true }).waitFor();
    await saved(c);
    const recovered = await records(c);
    assert.deepEqual(recovered.photos, afterRemoval.photos);
    const surviving = recovered.projects.find((p) => p.name === "Surviving edits (copy)");
    assert.equal(surviving.spreads[0].placements.length, 1);
    assert.equal(surviving.spreads[0].placements[0].copies, 4);
    assert.deepEqual(recovered.projects.filter((p) => p.id !== surviving.id), afterRemoval.projects);
    assert.deepEqual(errors, []);
    console.log("ok    partial recovery keeps available photos in an explicit copy only");
  } finally {
    await context.close();
  }
}
