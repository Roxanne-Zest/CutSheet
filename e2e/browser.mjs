import { chromium } from "playwright";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Find the Chromium this machine actually has.
 *
 * The browsers live in a shared image that is rebuilt independently of this
 * repo's Playwright version, so the two drift: the installed Playwright asks
 * for the build it was pinned against, the image has whichever is current, and
 * every e2e script dies on "Executable doesn't exist" until somebody edits a
 * hard-coded path. They used to carry that path four times over.
 *
 * So: an override if one is set, else the newest build in the browsers
 * directory, else let Playwright resolve it the normal way — which is the
 * right answer on a machine whose install matches.
 */
const BROWSERS = process.env.PLAYWRIGHT_BROWSERS_PATH ?? "/opt/pw-browsers";

/**
 * The chrome binary inside one build directory.
 *
 * Its subdirectory has been both `chrome-linux` and `chrome-linux64`, so the
 * known names are tried first and then anything one level down that is called
 * `chrome` — the point of this file is to stop the next rename breaking every
 * script again.
 */
const binaryIn = (build) => {
  for (const sub of ["chrome-linux64", "chrome-linux"]) {
    const exe = join(build, sub, "chrome");
    if (existsSync(exe)) return exe;
  }
  try {
    for (const entry of readdirSync(build, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const exe = join(build, entry.name, "chrome");
      if (existsSync(exe)) return exe;
    }
  } catch {
    // Unreadable build directory: nothing here.
  }
  return undefined;
};

const buildsIn = (dir) => {
  try {
    return readdirSync(dir)
      .filter((name) => /^chromium-\d+$/.test(name))
      // Newest build first, numerically — "chromium-1243" before "chromium-999".
      .sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)))
      .map((name) => join(dir, name));
  } catch {
    return [];
  }
};

export const chromiumPath = () => {
  const override = process.env.CHROMIUM_PATH;
  if (override && existsSync(override)) return override;
  for (const build of buildsIn(BROWSERS)) {
    const exe = binaryIn(build);
    if (exe) return exe;
  }
  return undefined;
};

/** Launch Chromium, saying which one when it is not the default. */
export const launch = async (options = {}) => {
  const executablePath = chromiumPath();
  if (executablePath) console.log(`      chromium: ${executablePath}`);
  return chromium.launch({ ...options, ...(executablePath ? { executablePath } : {}) });
};

/** Where the app remembers that the guided tour has been offered. */
export const TOUR_SEEN_KEY = "cutsheet.tour.seen";

/**
 * Mark the guided tour as already seen.
 *
 * A first visit opens the tour over the app and its backdrop takes the clicks,
 * so every script that drives the UI has to say it is not a first visit — set
 * this, then reload. Only `tour.mjs` wants the first-run behaviour, and it
 * clears the flag itself.
 */
export const dismissTour = (page) =>
  page.evaluate((key) => localStorage.setItem(key, "1"), TOUR_SEEN_KEY);

/** Journal groups the tool switcher, tour and licences in a dropdown. */
export async function openTools(page) {
  await page.locator(".topbar").waitFor();
  const toggle = page.getByRole("button", { name: "Tools", exact: true });
  if (await toggle.isVisible() && await toggle.getAttribute("aria-expanded") === "false") {
    await toggle.click();
  }
}
