import source from "pdfjs-dist/build/pdf.worker.min.mjs?url";

// Signal only after the local PDF.js module has installed its handlers.
const url = new URL(source, self.location.href);
const retry = new URL(self.location.href).searchParams.get("retry");
if (retry) url.searchParams.set("retry", retry);
void import(/* @vite-ignore */ url.href).then(
  (pdf) => self.postMessage(pdf.WorkerMessageHandler ? "ready" : "failed"),
  () => self.postMessage("failed"),
);
