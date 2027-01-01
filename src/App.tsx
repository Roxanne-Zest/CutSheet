import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { modules } from "./lib/deferred";
import { onDemand } from "./components/onDemand";
import { Icon } from "./components/Icon";
import { Licences } from "./components/Licences";
import { Tour } from "./components/Tour";
import { APP_NAME } from "./lib/app";
import { MODES, isMode, modeInfo } from "./lib/modes";
import type { AppMode } from "./lib/modes";
import { hasSeenTour, markTourSeen } from "./lib/tour";
import { licencePreview, openLicence } from "./lib/licence";
import { UnlockExports } from "./components/UnlockExports";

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

const initialMode = (): AppMode => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isMode(saved)) return saved;
  } catch {
    // Private browsing. The default is fine.
  }
  return "journal";
};

const Welcome = onDemand("the welcome page", "LaunchPage", modules.welcome);
const ReferenceCardPanel = onDemand(modeInfo("card").label, "ReferenceCardPanel", modules.card);
const SheetSizerPanel = onDemand(modeInfo("sizer").label, "SheetSizerPanel", modules.sizer);
const CutPathPanel = onDemand(modeInfo("cutpath").label, "CutPathPanel", modules.cutpath);
const JournalApp = onDemand(modeInfo("journal").label, "JournalApp", modules.journal);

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
  if (/^\/welcome\/?$/.test(location.pathname)) {
    return <Welcome onOpen={(target) => {
      location.assign(target === "licence" ? "/?licence=preview" : "/?open=" + target);
    }} />;
  }
  return <Studio />;
}

function Studio() {
  const [entry] = useState(() => new URLSearchParams(location.search).get("open"));
  const [preview, setPreview] = useState(licencePreview);
  const requested = isMode(entry) ? entry : entry === "sample" || entry === "weekend" ? "journal" : null;
  const [actionsRoot, setActionsRoot] = useState<HTMLDivElement | null>(null);
  // Choose the first tour panel before mounting any workspace. Opening the
  // saved journal first would start a second download and decode its photos.
  const [touring, setTouring] = useState(() => !requested && !preview && !hasSeenTour());
  const [savedMode] = useState(initialMode);
  const [mode, setMode] = useState<AppMode>(touring ? "card" : requested ?? savedMode);
  useEffect(() => {
    if (!requested) return;
    // A sample link opens the temporary journal once. Refreshing after the
    // visitor starts a real journal must return to their saved work.
    const url = new URL(location.href);
    url.searchParams.delete("open");
    history.replaceState(history.state, "", url);
    markTourSeen();
  }, [requested]);
  const [showLicences, setShowLicences] = useState(false);
  const licencesButton = useRef<HTMLButtonElement | null>(null);
  /**
   * The tool to hand back when the tour ends. The tour switches tools as it
   * goes and would otherwise abandon you on the last one it visited, which for
   * somebody halfway through a journal is a tour that moved their work.
   */
  const returnTo = useRef<AppMode | null>(touring ? savedMode : null);

  const [toolsOpen, setToolsOpen] = useState(false);
  const toolButton = useRef<HTMLButtonElement>(null);
  const toolMenu = useRef<HTMLDivElement>(null);
  const compact = mode === "journal" && !touring;

  // The journal keeps the header for the three steps. The rest of the tools
  // are still a single disclosure away, even if the journal fails to load.
  useEffect(() => {
    if (!toolsOpen || showLicences) return;
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && !toolMenu.current?.contains(event.target)
        && !toolButton.current?.contains(event.target)) setToolsOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setToolsOpen(false);
        toolButton.current?.focus();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [toolsOpen, showLicences]);

  const startTour = () => {
    setToolsOpen(false);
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
        startWithSample={entry === "weekend" || entry === "sample" ? entry : undefined}
        active={mode === "journal" && !touring && !showLicences}
        actionsRoot={actionsRoot}
        onPrinterCheck={() => setMode("card")}
      />
    ),
  };

  return (
    <div className="app">
      <header className={compact ? "topbar journal-header" : "topbar"} inert={touring}>
        <h1 data-tour="title" aria-label={APP_NAME}>
          <a href="/welcome" target="_blank" rel="noopener" aria-label={APP_NAME + " welcome page (new tab)"}>
            <img src="/wordmark.svg" alt={APP_NAME} width="800" height="176" />
          </a>
        </h1>
        {compact && <button type="button" ref={toolButton} className="ghost tool-toggle"
          aria-label="Tools" title="Tools, tour and licences" aria-expanded={toolsOpen}
          aria-controls="tools-panel" onClick={() => setToolsOpen(!toolsOpen)}>
          <Icon name="menu" size={21} />
        </button>}
        <div id="tools-panel" ref={toolMenu} hidden={compact && !toolsOpen}>
          <nav className="seg modes" data-tour="modes" aria-label="Tools">
            {MODES.map((m) => (
              <button
                key={m.id}
                className={mode === m.id ? "active" : ""}
                onClick={() => { setMode(m.id); setToolsOpen(false); }}
                title={m.tagline}
                aria-current={mode === m.id}
              >
                <Icon name={toolIcons[m.id]} />
                {m.label}
              </button>
            ))}
          </nav>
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
        </div>
        {preview && <button className="ghost preview-key" onClick={openLicence}
          aria-label="Preview export licence" title="Preview export licence">£19</button>}
        {mode === "journal" && <div id="studio-actions" ref={setActionsRoot} />}
      </header>

      {MODES.map(({ id }) => (
        <Workspace active={mode === id} key={id}>
          <div className={`app-body ${id}`} inert={touring}>
            {panels[id]}
          </div>
        </Workspace>
      ))}

      {preview && <UnlockExports onExit={() => setPreview(false)} />}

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
