import { useEffect, useMemo, useRef, useState } from "react";
import type { Asset } from "../types";
import { BAND_COLOR, BAND_LABEL, bandFor } from "../lib/quality";
import { Icon } from "./Icon";
import { MM_PER_INCH } from "../lib/units";

/**
 * The photo tray. Each thumbnail carries its quality dot, checked against the
 * largest slot the photo is currently sitting in — checked at drop, not at
 * generate.
 */
export function PhotoTray({
  assets,
  selectedId,
  worstSlotMm,
  placedCount,
  addLabel,
  reading,
  onAdd,
  onSelect,
  onRemove,
  onClearAll,
}: {
  assets: Asset[];
  selectedId: string | null;
  /** Largest slot this asset fills anywhere in the project, in mm. */
  worstSlotMm: Map<string, { w: number; h: number }>;
  /** How many of these are sitting in a slot, so clearing can say what it costs. */
  placedCount: number;
  addLabel: string;
  reading: boolean;
  onAdd: (files: FileList) => void;
  onSelect: (id: string | null) => void;
  onRemove: (id: string) => void;
  onClearAll: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [urls, setUrls] = useState<Map<string, string>>(new Map());

  useEffect(() => {
    const next = new Map<string, string>();
    for (const a of assets) next.set(a.id, URL.createObjectURL(a.blob));
    setUrls(next);
    return () => {
      for (const u of next.values()) URL.revokeObjectURL(u);
    };
  }, [assets]);

  const bands = useMemo(() => {
    const out = new Map<string, ReturnType<typeof bandFor>>();
    for (const a of assets) {
      const slot = worstSlotMm.get(a.id);
      if (!slot) continue;
      const dpi = Math.min(
        (a.w_px * MM_PER_INCH) / slot.w,
        (a.h_px * MM_PER_INCH) / slot.h,
      );
      out.set(a.id, bandFor(dpi));
    }
    return out;
  }, [assets, worstSlotMm]);

  return (
    <>
      <button
        className={`dropzone${over ? " over" : ""}`}
        disabled={reading}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          if (!reading) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (!reading && e.dataTransfer.files.length) onAdd(e.dataTransfer.files);
        }}
      >
        <Icon name="plus" /> {addLabel}
      </button>
      <input
        ref={input}
        disabled={reading}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          if (e.target.files?.length) onAdd(e.target.files);
          e.target.value = "";
        }}
      />

      <div className="tray">
        {assets.map((a) => {
          const band = bands.get(a.id);
          return (
            <div
              key={a.id}
              role="button"
              tabIndex={0}
              className={`chip${selectedId === a.id ? " selected" : ""}`}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("text/cutsheet-asset", a.id);
                e.dataTransfer.effectAllowed = "copy";
              }}
              onClick={() => onSelect(selectedId === a.id ? null : a.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect(selectedId === a.id ? null : a.id);
                }
              }}
              title={`${a.name} — ${a.w_px} x ${a.h_px} px${
                band ? `\n${BAND_LABEL[band]}` : ""
              }`}
            >
              {urls.get(a.id) && <img draggable={false} src={urls.get(a.id)} alt={a.name} />}
              {band && <span className="dot" style={{ background: BAND_COLOR[band] }} />}
              {band && <span className="placed-check"><Icon name="check" size={12} /></span>}
              <span className="px">{a.w_px} x {a.h_px}</span>
              <button
                disabled={reading}
                className="remove"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(a.id);
                }}
                onKeyDown={(e) => e.stopPropagation()}
                aria-label={`Remove ${a.name}`}
                title="Remove photo"
              >
                x
              </button>
            </div>
          );
        })}
      </div>

      {assets.length > 0 && (
        <>
          {confirmingClear ? (
            <div className="confirm">
              <b>Remove all {assets.length} photos?</b>
              <p>
                Photos used in other journals stay in the tray. The rest are removed from this browser for good.
                {placedCount > 0 &&
                  ` ${placedCount} of them ${
                    placedCount === 1 ? "is" : "are"
                  } in a spread, and those slots will empty.`}{" "}
                Your spreads and layouts stay.
              </p>
              <div className="row">
                <button
                  disabled={reading}
                  className="grow danger"
                  onClick={() => {
                    setConfirmingClear(false);
                    onClearAll();
                  }}
                >
                  Remove all {assets.length}
                </button>
                <button className="grow" onClick={() => setConfirmingClear(false)}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              disabled={reading}
              className="ghost danger"
              style={{ width: "100%", marginTop: 8 }}
              onClick={() => setConfirmingClear(true)}
            >
              Clear photos
            </button>
          )}

          <p className="hint">
            Drag a photo onto a slot, or select one here and click a slot. The dot is
            resolution at that photo&rsquo;s largest slot: green is 300 dpi or better.
          </p>
        </>
      )}
    </>
  );
}
