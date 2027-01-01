import { DecorationGuides } from "./DecorationGuides";
import type { JournalFormat, Template } from "../types";

/**
 * Layout picker. Thumbnails share one mm-to-px scale across every format, so a
 * Passport TN really does look smaller than a Hobonichi Cousin.
 *
 * The two sources are grouped: the hand-authored layouts and the parametric
 * ones cover some of the same ground, and a couple share a name.
 */

function Group({
  title,
  templates,
  format,
  activeId,
  mode,
  onPick,
  scale,
}: {
  title: string;
  templates: Template[];
  format: JournalFormat;
  activeId?: string;
  mode: "add" | "change";
  onPick: (templateId: string) => void;
  scale: number;
}) {
  if (templates.length === 0) return null;
  return (
    <>
      <h3 className="group-label">
        {title} <span>{templates.length}</span>
      </h3>
      <div className={`layouts${mode === "change" ? " changing" : ""}`}>
        {templates.map((t) => {
          const n = t.slots.length;
          return (
            <button
              key={t.id}
              aria-label={t.name}
              aria-pressed={activeId === t.id}
              className={`layout-btn${activeId === t.id ? " active" : ""}`}
              onClick={() => onPick(t.id)}
              title={`${t.name} — ${n} slot${n === 1 ? "" : "s"}\n${t.note}\n\n${
                mode === "change" ? "Re-flows this spread" : "Adds a new spread"
              }`}
            >
              <span
                className="layout-thumb"
                style={{
                  width: format.page_w_mm * scale,
                  height: format.page_h_mm * scale,
                }}
              >
                {t.slots.map((s) => (
                  <i
                    key={s.id}
                    style={{
                      left: s.x_mm * scale,
                      top: s.y_mm * scale,
                      width: s.w_mm * scale,
                      height: s.h_mm * scale,
                      borderRadius:
                        s.shape === "circle"
                          ? "50%"
                          : s.shape === "rounded"
                            ? `${Math.min(s.w_mm, s.h_mm) * 0.09 * scale}px`
                            : s.shape === "arch"
                              ? `${(s.w_mm / 2) * scale}px ${(s.w_mm / 2) * scale}px 0 0`
                              : undefined,
                      transform: s.rotation_deg
                        ? `rotate(${s.rotation_deg}deg)`
                        : undefined,
                    }}
                  />
                ))}
                <DecorationGuides guides={t.guides} scale={scale} miniature />
                <b className="slot-count">{n}</b>
              </span>
              <span className="caption">{t.name}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

export function LayoutGallery({
  templates,
  format,
  activeId,
  mode,
  onPick,
  /** px per mm, shared across all formats. */
  scale = 0.32,
}: {
  templates: Template[];
  format: JournalFormat;
  activeId?: string;
  mode: "add" | "change";
  onPick: (templateId: string) => void;
  scale?: number;
}) {
  const paired = templates.filter((t) => t.origin === "authored" && t.manualOnly);
  const authored = templates.filter((t) => t.origin === "authored" && !t.manualOnly);
  const generated = templates.filter((t) => t.origin === "generated" && !t.manualOnly);
  const fullPage = templates.filter((t) => t.manualOnly && !t.guides && t.id.endsWith("__framed-80"));
  const feature = templates.filter((t) => t.origin === "generated" && t.manualOnly && !t.guides && !fullPage.includes(t));
  const single = generated.filter((t) => t.slots.length === 1 && !t.tags.includes("writing"));
  const decorated = templates.filter((t) => t.origin === "generated" && t.guides?.length);
  const shared = { format, activeId, mode, onPick, scale };

  return (
    <>
      <Group title="Amalfi weekend" templates={paired} {...shared} />
      <Group title="Full page" templates={[...fullPage, ...single]} {...shared} />
      <Group title="Hero at the bottom" templates={feature} {...shared} />
      <Group title="Washi & stickers" templates={decorated} {...shared} />
      <p className="hint">Coloured guides show where to add tape and stickers. They won’t print.</p>
      <Group title="For this journal" templates={authored} {...shared} />
      <Group title="More layouts" templates={generated.filter((t) => !single.includes(t))} {...shared} />
    </>
  );
}
