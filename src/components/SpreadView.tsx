import { useEffect, useRef, useState } from "react";
import type { FrameWidth, JournalFormat, Placement, Slot, Spread, Template } from "../types";
import type { Source } from "../lib/raster";
import { orientedSize, panBy, zoomBy } from "../lib/geometry";
import type { CropContext } from "../lib/geometry";
import { assessCrop, BAND_COLOR } from "../lib/quality";
import { SlotCanvas } from "./SlotCanvas";
import { DecorationGuides } from "./DecorationGuides";
import { FrameHandles } from "./FrameHandles";
import { frameCrop } from "../lib/frames";

/**
 * One spread, rendered at `scale` px per mm. Slots are drop targets; a filled
 * slot can move between pages. Once selected, dragging pans the crop instead.
 */

export type SpreadViewProps = {
  spread: Spread;
  template: Template;
  format: JournalFormat;
  scale: number;
  sources: Map<string, Source>;
  selectedSlotId: string | null;
  labels: Map<string, string>;
  shapeOf: (slot: Slot, placement: Placement | undefined) => Slot["shape"];
  onSelectSlot: (slotId: string) => void;
  onDropAsset: (slotId: string, assetId: string) => void;
  onSwap?: (fromPage: string, fromSlot: string, toSlot: string) => void;
  onCropChange: (slotId: string, crop: Placement["crop"]) => void;
  onResize?: (size: FrameWidth) => void;
  cornerHandles?: boolean;
  interactive?: boolean;
};

/**
 * CSS radius matching what `pdfPaths.shapeSvgPath` will cut. Percentages are
 * per-axis in CSS, so a uniform corner radius has to be given in pixels.
 */
const radiusFor = (shape: Slot["shape"], w: number, h: number): string | undefined => {
  if (shape === "circle") return "50%";
  if (shape === "rounded") return `${Math.min(w, h) * 0.09}px`;
  if (shape === "arch") {
    const ry = Math.min(w / 2, h * 0.6);
    return `${w / 2}px ${w / 2}px 0 0 / ${ry}px ${ry}px 0 0`;
  }
  return undefined;
};

const cropContext = (
  placement: Placement,
  source: Source,
  slot: Slot,
): CropContext => {
  const { w, h } = orientedSize(source.w_px, source.h_px, placement.rotation);
  return {
    iw: w,
    ih: h,
    aspect: slot.w_mm / slot.h_mm,
    straighten_deg: placement.straighten_deg,
  };
};

export function SpreadView(props: SpreadViewProps) {
  const { spread, template, format, scale, sources, interactive = true } = props;
  const [dragOver, setDragOver] = useState<string | null>(null);
  const drag = useRef<{ slotId: string; x: number; y: number } | null>(null);
  const [preview, setPreview] = useState<FrameWidth | null>(null);
  const resizing = props.onResize && template.slots.find((s) => s.id === props.selectedSlotId);
  useEffect(() => { setPreview(null); }, [resizing?.id, spread.id]);

  return (
    <div
      className="spread"
      style={{ width: format.page_w_mm * scale, height: format.page_h_mm * scale }}
    >
      <DecorationGuides guides={template.guides} scale={scale} miniature={!interactive} />
      {template.slots.map((original) => {
        const slot = original === resizing && preview ? { ...original, ...preview } : original;
        const placement = spread.placements.find((p) => p.slotId === slot.id);
        const source = placement ? sources.get(placement.assetId) : undefined;
        const shape = props.shapeOf(slot, placement);
        const w = slot.w_mm * scale;
        const h = slot.h_mm * scale;
        const selected = props.selectedSlotId === slot.id;
        const movable = !!(interactive && props.onSwap && placement && !selected);
        const label = props.labels.get(slot.id);

        function pan(dx: number, dy: number) {
          if (!placement || !source) return;
          const ctx = cropContext(placement, source, slot);
          // Display axes follow the crop, so undo the straighten to get
          // back into image space before panning.
          const th = (placement.straighten_deg * Math.PI) / 180;
          const srcPerPx = (placement.crop.w * ctx.iw) / w;
          const ix = (dx * Math.cos(th) - dy * Math.sin(th)) * srcPerPx;
          const iy = (dx * Math.sin(th) + dy * Math.cos(th)) * srcPerPx;
          props.onCropChange(
            slot.id,
            panBy(placement.crop, ctx, -ix / ctx.iw, -iy / ctx.ih),
          );
        }

        const quality =
          placement && source
            ? assessCrop(
                placement.crop,
                cropContext(placement, source, slot),
                slot.w_mm,
                slot.h_mm,
              )
            : null;

        return (
          <div
            key={slot.id}
            role={interactive ? "button" : undefined}
            tabIndex={interactive ? 0 : undefined}
            aria-pressed={interactive ? selected : undefined}
            aria-label={interactive
              ? `${label ?? "Empty slot " + slot.id}, ${slot.w_mm} × ${slot.h_mm} mm`
              : undefined}
            draggable={movable}
            onDragStart={(e) => {
              if (!movable) return;
              e.stopPropagation();
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("application/x-journal-spread", spread.id);
              e.dataTransfer.setData("application/x-journal-slot", slot.id);
            }}
            onKeyDown={(e) => {
              if (!interactive) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                props.onSelectSlot(slot.id);
              } else if (selected && placement && e.key.startsWith("Arrow")) {
                e.preventDefault();
                const step = e.shiftKey ? 12 : 3;
                const dx = e.key === "ArrowRight" ? step : e.key === "ArrowLeft" ? -step : 0;
                const dy = e.key === "ArrowDown" ? step : e.key === "ArrowUp" ? -step : 0;
                pan(dx, dy);
              }
            }}
            className={[
              "slot",
              shape,
              source ? "filled" : "",
              selected ? "selected" : "",
              dragOver === slot.id ? "over" : "",
            ]
              .filter(Boolean)
              .join(" ")}
            style={{
              left: slot.x_mm * scale,
              top: slot.y_mm * scale,
              width: w,
              height: h,
              borderRadius: radiusFor(shape, w, h),
              transform: slot.rotation_deg ? `rotate(${slot.rotation_deg}deg)` : undefined,
            }}
            onClick={() => interactive && props.onSelectSlot(slot.id)}
            onDragOver={(e) => {
              if (!interactive) return;
              const types = e.dataTransfer.types;
              if (!types.includes("text/cutsheet-asset") && !types.includes("application/x-journal-slot")) return;
              e.preventDefault();
              setDragOver(slot.id);
            }}
            onDragLeave={() => setDragOver(null)}
            onDrop={(e) => {
              if (!interactive) return;
              e.preventDefault();
              setDragOver(null);
              const assetId = e.dataTransfer.getData("text/cutsheet-asset");
              if (assetId) props.onDropAsset(slot.id, assetId);
              const fromPage = e.dataTransfer.getData("application/x-journal-spread");
              const fromSlot = e.dataTransfer.getData("application/x-journal-slot");
              if (fromPage && fromSlot && (fromPage !== spread.id || fromSlot !== slot.id)) {
                props.onSwap?.(fromPage, fromSlot, slot.id);
              }
            }}
            onPointerDown={(e) => {
              if (!interactive || movable || !placement || !source) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { slotId: slot.id, x: e.clientX, y: e.clientY };
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d || d.slotId !== slot.id || !placement || !source) return;
              const dx = e.clientX - d.x;
              const dy = e.clientY - d.y;
              if (dx === 0 && dy === 0) return;
              drag.current = { ...d, x: e.clientX, y: e.clientY };

              pan(dx, dy);
            }}
            onPointerUp={() => {
              drag.current = null;
            }}
            onPointerCancel={() => {
              drag.current = null;
            }}
            onWheel={(e) => {
              if (!interactive || !selected || !placement || !source) return;
              const ctx = cropContext(placement, source, slot);
              const factor = e.deltaY < 0 ? 1.08 : 1 / 1.08;
              props.onCropChange(slot.id, zoomBy(placement.crop, ctx, factor));
            }}
          >
            {placement && source ? (
              <SlotCanvas
                source={source}
                crop={slot === original ? placement.crop :
                  frameCrop(placement.crop, cropContext(placement, source, original), slot.w_mm / slot.h_mm)}
                rotation={placement.rotation}
                straighten_deg={placement.straighten_deg}
                shape={shape}
                w_px={Math.round(w)}
                h_px={Math.round(h)}
              />
            ) : (
              // At thumbnail scale the text is unreadable, so leave the slot blank.
              interactive &&
              w > 40 && (
                <div className="empty-label">
                  <span>
                    {Math.round(slot.w_mm)} x {Math.round(slot.h_mm)} mm
                  </span>
                  {w > 54 && <span>drop a photo</span>}
                </div>
              )
            )}

            {interactive && label && <span className="pid">{label}</span>}
            {interactive && quality && (
              <span
                className="qdot"
                title={`${Math.round(quality.dpi)} dpi — needs ${quality.requiredPx.w} x ${quality.requiredPx.h} px`}
                style={{ background: BAND_COLOR[quality.band] }}
              />
            )}
          </div>
        );
      })}
      {resizing && props.onResize && (
        <FrameHandles key={resizing.id} corners={props.cornerHandles} slot={resizing} spread={spread} format={format}
          scale={scale} preview={preview} onPreview={setPreview} onCommit={props.onResize} />
      )}
    </div>
  );
}
