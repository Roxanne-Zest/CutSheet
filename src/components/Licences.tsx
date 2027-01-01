import { useEffect, useRef, useState } from "react";
import { APP_NAME } from "../lib/app";

type Licence = { name: string; version: string; licence: string; text: string };

/**
 * The third-party licences page. The texts load only when it is opened.
 *
 * Close and Escape both go through the browser's own `close` event, so
 * `onClose` runs once the page behind is usable again and can take focus.
 */
export function Licences({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const [list, setList] = useState<Licence[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
    import("../data/licences.json").then(
      (m) => setList(m.default),
      () => setFailed(true),
    );
  }, []);

  return (
    <dialog ref={ref} className="licences" aria-labelledby="licences-title" onClose={onClose}>
      <header>
        <h2 id="licences-title">Third-party licences</h2>
        <button onClick={() => ref.current?.close()}>Close</button>
      </header>
      <p className="hint">{APP_NAME} is built with this open-source software.</p>
      {failed && <p className="hint warn">Could not load the licences. Check your connection and reopen this page.</p>}
      {!list && !failed && <p className="hint">Loading…</p>}
      <details>
        <summary>Typefaces <span>SIL Open Font Licence</span></summary>
        <p>Read the local notices for <a href="/fonts/dm-sans-OFL.txt" target="_blank" rel="noreferrer">DM Sans</a>,{" "}
          <a href="/fonts/fraunces-OFL.txt" target="_blank" rel="noreferrer">Fraunces</a>,{" "}
          <a href="/fonts/lora-OFL.txt" target="_blank" rel="noreferrer">Lora</a> and{" "}
          <a href="/fonts/caveat-OFL.txt" target="_blank" rel="noreferrer">Caveat</a>.</p>
      </details>
      {list?.map((l) => (
        <details key={l.name}>
          <summary>
            {l.name} <span>{l.version} · {l.licence}</span>
          </summary>
          <pre>{l.text}</pre>
        </details>
      ))}
    </dialog>
  );
}
