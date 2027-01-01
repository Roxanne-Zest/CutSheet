/**
 * The product name, in the one place it is written down.
 *
 * `index.html` takes it through a Vite plugin. `package.json` cannot import
 * anything, so `app.test.ts` checks that it agrees.
 *
 * Storage keys (`cutsheet`, `cutsheet.mode`, `cutsheet.tour.seen`) are not the
 * product name and must not follow it: renaming them would lose saved work.
 */
export const APP_NAME = "Snip & Place";

// Polar retains the original browser label for activations made before the rename.
export const LEGACY_ACTIVATION_PREFIX = "Little Rule · ";

/** The name as a file name or package name. */
export const APP_SLUG = APP_NAME.toLowerCase().replace(/[^a-z0-9]+/g, "-");
