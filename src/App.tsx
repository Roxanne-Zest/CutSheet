import { useEffect, useRef, useState } from "react";
import { JournalApp } from "./JournalApp";
import { ReferenceCardPanel } from "./components/ReferenceCardPanel";
import { SheetSizerPanel } from "./components/SheetSizerPanel";
import { CutPathPanel } from "./components/CutPathPanel";
import { Licences } from "./components/Licences";
import { Tour } from "./components/Tour";
import { APP_NAME } from "./lib/app";
import { MODES, isMode, modeInfo } from "./lib/modes";
import type { AppMode } from "./lib/modes";
import { hasSeenTour, markTourSeen } from "./lib/tour";

/**
 * Four tools, one promise: what you specify in millimetres is what comes out
 * of the printer in millimetres.
 *
 * Journal does it for photos you laid out yourself, the sheet sizer for
 * artwork somebody else made, the cut path for a plotter. The reference card
 * is how you find out whether your printer is playing along at all — which is
 * why it comes first in the list even though it is the smallest of the four,
 * and why the guided tour starts there rather than wherever you landed.
 *
 * The list itself lives in `lib/modes.ts`, so the tour walks the same four.
 */

export type { AppMode };

const STORAGE_KEY = "cutsheet.mode";

/** The last word of the name takes the accent colour. */
const firstWords = APP_NAME.split(" ").slice(0, -1).join(" ");
const lastWord = APP_NAME.split(" ").at(-1);

const initialMode = (): AppMode => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isMode(saved)) return saved;
  } catch {
    // Private browsing. The default is fine.
  }
  return "journal";
};

export default function App() {
  const [mode, setMode] = useState<AppMode>(initialMode);
  /**
   * The tour opens by itself the first time and never again — it is an offer,
   * not a gate. After that the Tour button is the only way back in.
   */
  const [touring, setTouring] = useState(false);
  const [showLicences, setShowLicences] = useState(false);
  const licencesButton = useRef<HTMLButtonElement | null>(null);
  /**
   * The tool to hand back when the tour ends. The tour switches tools as it
   * goes and would otherwise abandon you on the last one it visited, which for
   * somebody halfway through a journal is a tour that moved their work.
   */
  const returnTo = useRef<AppMode | null>(null);

  const startTour = () => {
    returnTo.current = mode;
    setTouring(true);
  };

  const endTour = () => {
    setTouring(false);
    if (returnTo.current) setMode(returnTo.current);
    returnTo.current = null;
  };

  useEffect(() => {
    if (hasSeenTour()) return;
    markTourSeen();
    returnTo.current = initialMode();
    setTouring(true);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // Nothing to do — the mode just will not persist.
    }
  }, [mode]);

  const current = modeInfo(mode);

  return (
    <div className="app">
      <header className="topbar">
        <h1 data-tour="title">
          {firstWords} <span>{lastWord}</span>
        </h1>
        <nav className="seg modes" data-tour="modes">
          {MODES.map((m) => (
            <button
              key={m.id}
              className={mode === m.id ? "active" : ""}
              onClick={() => setMode(m.id)}
              title={m.tagline}
              aria-current={mode === m.id}
            >
              {m.label}
            </button>
          ))}
        </nav>
        <span className="tagline">{current.tagline}</span>
        <span className="spacer" />
        <button
          className="ghost tour-open"
          data-tour="replay"
          onClick={startTour}
          title="Walk through the four tools, in the order that keeps the millimetres honest"
        >
          Tour
        </button>
        <button ref={licencesButton} className="ghost" onClick={() => setShowLicences(true)}>
          Licences
        </button>
      </header>

      <div className={`app-body ${mode}`}>
        {mode === "journal" && <JournalApp />}
        {mode === "card" && <ReferenceCardPanel />}
        {mode === "sizer" && <SheetSizerPanel />}
        {mode === "cutpath" && <CutPathPanel />}
      </div>

      {showLicences && (
        <Licences
          onClose={() => {
            setShowLicences(false);
            licencesButton.current?.focus();
          }}
        />
      )}

      {touring && (
        <Tour mode={mode} onGoToMode={setMode} onClose={endTour} />
      )}
    </div>
  );
}
