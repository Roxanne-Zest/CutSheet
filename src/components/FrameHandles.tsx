import { useRef } from "react";
import type { PointerEvent } from "react";
import type { FrameWidth, JournalFormat, Slot, Spread } from "../types";
import { moveEdge } from "../lib/frames";
import type { Edge } from "../lib/frames";

export function FrameHandles({ slot, spread, format, scale, preview, onPreview, onCommit, corners }: {
  corners?: boolean;
  slot: Slot;
  spread: Spread;
  format: JournalFormat;
  scale: number;
  preview: FrameWidth | null;
  onPreview: (frame: FrameWidth | null) => void;
  onCommit: (frame: FrameWidth) => void;
}) {
  const drag = useRef<{ pointer: number; start: number } | null>(null);
  const shown = preview ?? slot;
  const move = (edge: Edge, delta: number) => moveEdge(spread, format, slot, edge, delta);
  const widthAt = (edge: Edge, e: PointerEvent) =>
    move(edge, (e.clientX - drag.current!.start) / scale);

  const edges: Edge[] = corners ? ["left", "right", "left", "right"] : ["left", "right"];
  return (
    <div className={corners ? "resize-box corners" : "resize-box"} style={{
      left: shown.x_mm * scale, top: slot.y_mm * scale, width: shown.w_mm * scale,
      height: slot.h_mm * scale, transform: `rotate(${slot.rotation_deg}deg)`,
    }} onClick={(e) => e.stopPropagation()}>
      {(!corners || preview) && <span className={slot.h_mm * scale < 85 || shown.w_mm * scale < 75 ? "above" : ""}
        aria-live="polite">{shown.w_mm} mm</span>}
      {edges.map((edge, index) => (
        <button key={index} className={`resize-handle ${edge} ${index < 2 ? "top" : "bottom"}`}
          aria-label={corners ? `Resize width from ${index < 2 ? "top" : "bottom"} ${edge}` : `Resize ${edge} edge`}
          title="Drag or use the left and right arrow keys"
          onPointerDown={(e) => {
            if (e.button !== 0 || drag.current) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { pointer: e.pointerId, start: e.clientX };
          }}
          onPointerMove={(e) => {
            if (drag.current?.pointer === e.pointerId) onPreview(widthAt(edge, e));
          }}
          onPointerUp={(e) => {
            if (drag.current?.pointer !== e.pointerId) return;
            const frame = widthAt(edge, e);
            drag.current = null;
            onPreview(null);
            if (frame.w_mm !== slot.w_mm) onCommit(frame);
          }}
          onLostPointerCapture={(e) => {
            if (drag.current?.pointer === e.pointerId) {
              drag.current = null;
              onPreview(null);
            }
          }}
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            const frame = move(edge, (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 0.1 : 1));
            if (frame.w_mm !== slot.w_mm) onCommit(frame);
          }}
        />
      ))}
    </div>
  );
}
