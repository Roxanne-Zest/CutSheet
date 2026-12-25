import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { onDemand } from "./components/onDemand";
import { Icon } from "./components/Icon";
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

const ReferenceCardPanel = onDemand(modeInfo("card").label,
  async () => (await import("./components/ReferenceCardPanel")).ReferenceCardPanel);
const SheetSizerPanel = onDemand(modeInfo("sizer").label,
  async () => (await import("./components/SheetSizerPanel")).SheetSizerPanel);
const CutPathPanel = onDemand(modeInfo("cutpath").label,
  async () => (await import("./components/CutPathPanel")).CutPathPanel);
const JournalApp = onDemand(modeInfo("journal").label,
  async () => (await import("./JournalApp")).JournalApp);

const toolIcons: Record<AppMode, string> = {
  card: "printer",
  sizer: "ruler2",
  cutpath: "cut",
  journal: "book",
};

/**
 * Keep each visited workspace alive, including its uploads and canvas state.
 * Only the active portal is in the document, so the tour, file pickers and
 * keyboard navigation always act on the tool the user is looking at.
 */
function Workspace({ active, children }: { active: boolean; children: ReactNode }) {
  const mount = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!active) return;
    const node = panel ?? document.createElement("div");
    mount.current?.appendChild(node);
    if (!panel) setPanel(node);
    return () => node.remove();
  }, [active, panel]);

  return (
    <>
      {active && <div ref={mount} className="tool-mount" />}
      {panel && createPortal(children, panel)}
    </>
  );
}

export default function App() {
  const [actionsRoot, setActionsRoot] = useState<HTMLDivElement | null>(null);
  // Choose the first tour panel before mounting any workspace. Opening the
  // saved journal first would start a second download and decode its photos.
  const [touring, setTouring] = useState(() => !hasSeenTour());
  const [savedMode] = useState(initialMode);
  const [mode, setMode] = useState<AppMode>(touring ? "card" : savedMode);
  const [showLicences, setShowLicences] = useState(false);
  const licencesButton = useRef<HTMLButtonElement | null>(null);
  /**
   * The tool to hand back when the tour ends. The tour switches tools as it
   * goes and would otherwise abandon you on the last one it visited, which for
   * somebody halfway through a journal is a tour that moved their work.
   */
  const returnTo = useRef<AppMode | null>(touring ? savedMode : null);

  const startTour = () => {
    returnTo.current = mode;
    setMode("card");
    setTouring(true);
  };

  const endTour = () => {
    setTouring(false);
    if (returnTo.current) setMode(returnTo.current);
    returnTo.current = null;
  };

  useEffect(() => {
    if (touring) {
      markTourSeen();
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // Nothing to do — the mode just will not persist.
    }
  }, [mode, touring]);

  const panels = {
    card: <ReferenceCardPanel />,
    sizer: <SheetSizerPanel />,
    cutpath: <CutPathPanel />,
    journal: (
      <JournalApp
        active={mode === "journal" && !touring && !showLicences}
        actionsRoot={actionsRoot}
        onPrinterCheck={() => setMode("card")}
      />
    ),
  };

  return (
    <div className="app">
      <header className="topbar" inert={touring}>
        <h1 data-tour="title" aria-label={APP_NAME}>
          <img src="/favicon.svg" alt="" />
          <span>{firstWords} <em>{lastWord}</em></span>
        </h1>
        <nav className="seg modes" data-tour="modes" aria-label="Tools">
          {MODES.map((m) => (
            <button
              key={m.id}
              className={mode === m.id ? "active" : ""}
              onClick={() => setMode(m.id)}
              title={m.tagline}
              aria-current={mode === m.id}
            >
              <Icon name={toolIcons[m.id]} />
              {m.label}
            </button>
          ))}
        </nav>
        <span className="spacer" />
        <button
          className="ghost tour-open"
          data-tour="replay"
          aria-label="Tour"
          onClick={startTour}
          title="Walk through the four tools, in the order that keeps the millimetres honest"
        >
          <Icon name="help" size={20} />
          <span>Tour</span>
        </button>
        <button
          ref={licencesButton}
          className="ghost"
          aria-label="Licences"
          title="Licences"
          onClick={() => setShowLicences(true)}
        >
          <Icon name="paper" />
          <span>Licences</span>
        </button>
        {mode === "journal" && <div id="studio-actions" ref={setActionsRoot} />}
      </header>

      {MODES.map(({ id }) => (
        <Workspace active={mode === id} key={id}>
          <div className={`app-body ${id}`} inert={touring}>
            {panels[id]}
          </div>
        </Workspace>
      ))}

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
