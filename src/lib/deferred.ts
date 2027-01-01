// Repeating import() with the same URL can return a cached failure, even
// after reconnecting. Each explicit retry gives the entry and its relative
// dependencies a fresh path. The server still serves this build's files.
let attempt = Date.now();

// A 200 response can still be empty or truncated. The marker at the end
// of studio.css must be applied before any Journal controls can mount.
function stylesReady(name: string) {
  return name !== "JournalApp" ||
    getComputedStyle(document.documentElement).getPropertyValue("--journal-ready").trim() === "1";
}

function loadedStyle(name: string, css: string) {
  if (!stylesReady(name)) return false;
  return Array.from(document.styleSheets).some((sheet) => {
    if (!sheet.href || new URL(sheet.href).pathname !== "/" + css) return false;
    // A failed link can leave an inaccessible sheet in the list.
    try { return sheet.cssRules.length > 0; } catch { return false; }
  });
}

async function retryModule<T>(name: string, id: number): Promise<T> {
  const meta = document.querySelector<HTMLMetaElement>(`meta[name="module-${name}"]`);
  const [file, ...styles] = meta?.content.split(" ") ?? [];
  const match = /^assets\/tools\/current\/([\w-]+\.js)$/.exec(file);
  if (!match) throw new Error("Tool unavailable");

  for (const css of styles) {
    if (!/^assets\/[\w-]+\.css$/.test(css)) throw new Error("Styles unavailable");
    if (loadedStyle(name, css)) continue;

    // Vite remembers a failed CSS preload too. Don't mount the editor until
    // its stylesheet is ready, otherwise the canvas can cover the controls.
    await new Promise<void>((resolve, reject) => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = `/${css}?retry=${id}`;
      const failed = () => { link.remove(); reject(new Error("Styles unavailable")); };
      link.onload = () => loadedStyle(name, css) ? resolve() : failed();
      link.onerror = failed;
      document.head.append(link);
    });
  }
  return import(/* @vite-ignore */ `/assets/retry/${id}/${match[1]}?retry=${id}`);
}

// All five entries import pdf-lib. After a failure they must use the same
// fresh directory, or another tool can hit the original broken dependency.
const pdfEntries = new Set(["pdf", "sizerPdf", "refCardPdf", "pathPdf", "sheetPdfSize"]);
const pdfRetry = { id: 0 };

// Keep the good promise, including a successful retry. A failed attempt
// is retried only when the user asks, without reloading the other editors.
function deferred<T extends object>(
  name: string, load: () => Promise<T>, ...required: (keyof T)[]
) {
  const retry = pdfEntries.has(name) ? pdfRetry : { id: 0 };
  let current: Promise<T> | undefined;
  const invalidate = () => {
    current = undefined;
    retry.id = ++attempt;
  };
  const get = () => current ??= (async () => {
    const mod = retry.id && import.meta.env.PROD ? await retryModule<T>(name, retry.id) : await load();
    if (import.meta.env.PROD && !stylesReady(name)) throw new Error("Styles unavailable");
    // Empty JavaScript is a valid module. Handing its missing component to
    // React.lazy would unmount the entire application.
    if (required.some(key => typeof mod[key] !== "function")) throw new Error("Incomplete tool");
    return mod;
  })().catch((error) => {
    invalidate();
    throw error;
  });
  return Object.assign(get, { invalidate });
}

// Declare imports in the app shell. Even when a panel came from a retry,
// its other tools still use normal, independently recoverable imports.
export const modules = {
  welcome: deferred("LaunchPage", () => import("../components/LaunchPage"), "LaunchPage"),
  backup: deferred("journalBackup", () => import("./journalBackup"), "createJournalBackup", "restoreJournalBackup"),
  card: deferred("ReferenceCardPanel", () => import("../components/ReferenceCardPanel"), "ReferenceCardPanel"),
  sizer: deferred("SheetSizerPanel", () => import("../components/SheetSizerPanel"), "SheetSizerPanel"),
  cutpath: deferred("CutPathPanel", () => import("../components/CutPathPanel"), "CutPathPanel"),
  journal: deferred("JournalApp", () => import("../JournalApp"), "JournalApp"),
  trip: deferred("TripArranger", () => import("../components/TripArranger"), "TripArranger"),
  sample: deferred("sampleJournal", () => import("./sampleJournal"), "sampleJournal"),
  photos: deferred("photoImport", () => import("./photoImport"), "readImageMeta", "takenAtOf", "photoSignature"),
  processing: deferred("processing", () => import("./cutpath/processing"),
    "previewFrame", "exportFrame", "compositeArtwork", "rasterisePolys", "pdfFitError", "offsetPolys", "boundsOf",
    "cricutInset", "cricutPrintPolys", "toCricutSvg", "toPdf", "toSvg", "suggestStickerTolerance"),
  pdf: deferred("pdf", () => import("./pdf"), "generatePdf"),
  sizerPdf: deferred("sizerPdf", () => import("./sizerPdf"), "generateSizerPdf"),
  refCardPdf: deferred("refCardPdf", () => import("./refCardPdf"), "renderReferenceCard"),
  pathPdf: deferred("pathPdf", () => import("./cutpath/pathPdf"), "renderPathPdf"),
  sheetPdfSize: deferred("sheetPdfSize", () => import("./sheetPdfSize"), "pdfPageSize"),
  pdfReader: deferred("pdfReader", () => import("pdfjs-dist"), "getDocument", "PDFWorker"),
};
