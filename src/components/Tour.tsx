import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { AppMode } from "../lib/modes";
import { placeCard, TOUR } from "../lib/tour";
import type { Placed, Rect } from "../lib/tour";

/**
 * The guided tour's overlay: a spotlight on the control being described and a
 * card beside it.
 *
 * It takes over while it runs. The alternative — leaving the app live
 * underneath — reads as an invitation to click, and a step that has just
 * switched tools for you would then be describing a panel you clicked away
 * from. Escape, Skip and the last Done all end it.
 */

export type TourProps = {
  /** Which tool is on screen, so a step can ask for a different one. */
  mode: AppMode;
  onGoToMode: (mode: AppMode) => void;
  onClose: () => void;
};

/** How far the spotlight stands off the control it is ringing. */
const VEIL_PAD = 6;

const rectOf = (el: Element): Rect => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};

/** The first anchor that is actually on the page, if any. */
const findAnchor = (anchors: string[] | undefined): Element | null => {
  for (const sel of anchors ?? []) {
    const el = document.querySelector(sel);
    if (el) return el;
  }
  return null;
};

export function Tour(props: TourProps) {
  const [i, setI] = useState(0);
  const [target, setTarget] = useState<Rect | null>(null);
  const [placed, setPlaced] = useState<Placed>({ left: 0, top: 0, side: "sheet" });
  const cardRef = useRef<HTMLDivElement>(null);

  const step = TOUR[Math.min(i, TOUR.length - 1)];
  const last = i >= TOUR.length - 1;

  // A step that belongs to another tool switches to it. Done here rather than
  // asked of the reader, so every step can point at a control that exists.
  useEffect(() => {
    if (step.mode && step.mode !== props.mode) props.onGoToMode(step.mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step.mode, props.mode]);

  const measure = useCallback(() => {
    const el = findAnchor(step.anchor);
    const rect = el ? rectOf(el) : null;
    setTarget(rect);
    const card = cardRef.current;
    const size = card
      ? { w: card.offsetWidth, h: card.offsetHeight }
      : { w: 360, h: 220 };
    setPlaced(
      placeCard(
        rect,
        size,
        { w: window.innerWidth, h: window.innerHeight },
        step.prefer,
      ),
    );
  }, [step]);

  /**
   * Wait for the step's anchor to turn up, however long that takes.
   *
   * It is never there on the first frame: switching tools renders a new panel,
   * and the journal's rails only exist once its project has come back out of
   * IndexedDB. A bounded poll was the first attempt and it was wrong — it gave
   * up after a second and a half and then never looked again, so a slow load
   * left that step permanently pointing at nothing. Watching the DOM instead
   * costs nothing while the page is still and cannot time out.
   *
   * Once the anchor is found it is scrolled into view and re-measured twice, to
   * catch where it settles rather than where it set off from.
   */
  useLayoutEffect(() => {
    let anchor: Element | null = null;
    const timers: number[] = [];

    const attempt = () => {
      const el = findAnchor(step.anchor);
      anchor = el;
      if (el) {
        el.scrollIntoView({ block: "center", inline: "nearest" });
        timers.push(window.setTimeout(measure, 140), window.setTimeout(measure, 420));
      }
      measure();
    };

    attempt();
    // A fallback (for example the toolbar) can be ready before the tool's
    // own controls. Move to the preferred target as soon as it mounts.
    const observer = new MutationObserver(() => {
      if (findAnchor(step.anchor) !== anchor) attempt();
    });
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      for (const t of timers) window.clearTimeout(t);
    };
  }, [measure, step, props.mode]);

  useEffect(() => {
    const again = () => measure();
    window.addEventListener("resize", again);
    window.addEventListener("scroll", again, true);
    return () => {
      window.removeEventListener("resize", again);
      window.removeEventListener("scroll", again, true);
    };
  }, [measure]);

  const next = () => (last ? props.onClose() : setI((n) => n + 1));
  const back = () => setI((n) => Math.max(0, n - 1));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") props.onClose();
      if (e.key === "ArrowRight" || e.key === "Enter") next();
      if (e.key === "ArrowLeft") back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, last]);

  return (
    <div className="tour" role="dialog" aria-modal="true" aria-label="Guided tour">
      {/* One element dims everything outside the target: a transparent box over
          the target with an enormous shadow around it. */}
      <div
        className={`tour-veil${target ? "" : " whole"}`}
        style={
          target
            ? {
                left: target.x - VEIL_PAD,
                top: target.y - VEIL_PAD,
                width: target.w + 2 * VEIL_PAD,
                height: target.h + 2 * VEIL_PAD,
              }
            : undefined
        }
      />

      <div
        ref={cardRef}
        className={`tour-card ${placed.side}`}
        style={{ left: placed.left, top: placed.top }}
        data-tour-step={step.id}
      >
        <div className="tour-head">
          <span className="tour-count">
            {i + 1} of {TOUR.length}
          </span>
          <button className="tour-skip" onClick={props.onClose}>
            {last ? "Close" : "Skip tour"}
          </button>
        </div>
        <h3>{step.title}</h3>
        <p>{step.body}</p>
        <div className="tour-foot">
          <div className="tour-dots" aria-hidden="true">
            {TOUR.map((s, n) => (
              <i key={s.id} className={n === i ? "on" : n < i ? "done" : ""} />
            ))}
          </div>
          <div className="row">
            <button onClick={back} disabled={i === 0}>
              Back
            </button>
            <button className="primary" onClick={next} autoFocus>
              {last ? "Done" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
