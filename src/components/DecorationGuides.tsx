import type { DecorationGuide } from "../types";

/** Planning aids sit outside the drop targets and never become print items. */
export function DecorationGuides({ guides, scale, miniature = false }: {
  guides?: DecorationGuide[];
  scale: number;
  miniature?: boolean;
}) {
  return guides?.map(({ kind, x_mm, y_mm, w_mm, h_mm }, i) => {
    const width = w_mm * scale;
    const height = h_mm * scale;
    if (kind === "notes") return (
      <span key={i} className="decoration-guide notes" role="img"
        aria-hidden={miniature} aria-label="Space for handwriting"
        style={{ left: x_mm * scale, top: y_mm * scale, width, height }} />
    );
    const vertical = kind === "washi" && height > width;
    const mm = Math.min(w_mm, h_mm);
    const label = kind === "washi" ? `${mm} mm washi` : `Sticker · ${mm} mm`;
    const room = kind === "washi" ? Math.min(width, height) >= 11 : width >= 39;
    return (
      <span
        key={i}
        className={`decoration-guide ${kind}${vertical ? " vertical" : ""}`}
        style={{ left: x_mm * scale, top: y_mm * scale, width, height }}
        aria-hidden={miniature}
        role="img"
        aria-label={label}
      >
        {!miniature && room && (kind === "washi" ? label : <>Sticker<br />{mm} mm</>)}
      </span>
    );
  });
}
