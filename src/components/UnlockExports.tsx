import { useEffect, useRef, useState } from "react";
import {
  activate, deactivate, licenceMessage, licencePreview, LICENCE_EVENT,
  sandboxConfig, savedActivation, validate,
} from "../lib/licence";
import { APP_NAME } from "../lib/app";
import "./unlockExports.css";

export function UnlockExports({ onExit }: { onExit?: () => void }) {
  const [message, setMessage] = useState<string | null>(() => licencePreview() ? "" : null);
  useEffect(() => {
    const open = (event: Event) => setMessage((event as CustomEvent<string>).detail);
    window.addEventListener(LICENCE_EVENT, open);
    return () => window.removeEventListener(LICENCE_EVENT, open);
  }, []);
  if (message === null) return null;
  function exit() {
    const url = new URL(location.href);
    url.searchParams.delete("licence");
    history.replaceState(history.state, "", url);
    setMessage(null);
    onExit?.();
  }
  return <LicenceDialog initialError={message} close={() => setMessage(null)} exit={exit} />;
}

function LicenceDialog({ initialError, close, exit }: {
  initialError: string; close: () => void; exit: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState(initialError);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const config = sandboxConfig();
  const saved = config && savedActivation(config);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  async function act(action: "activate" | "validate" | "deactivate") {
    if (!config || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (action === "activate") await activate(config, input.current?.value ?? "");
      if (action === "deactivate") {
        await deactivate(config);
        setNotice("Browser released. Your photos and projects are unchanged.");
      } else if (await validate(config)) {
        setNotice("Test key verified. Close this window and choose your export again.");
      } else {
        setError("No key saved. Please activate this browser.");
      }
    } catch (e) {
      setError(licenceMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog className="lr-unlock" ref={ref} aria-labelledby="unlock-title"
      onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}>
      <div className="unlock-top">
        <strong>Payment preview</strong>
        <button className="ghost" onClick={close} disabled={busy}>Close</button>
      </div>
      <h2 id="unlock-title">{saved ? "Manage test licence" : "Unlock your exports"}</h2>
      <p className="unlock-price">£19 once <span>including UK VAT</span></p>
      <p>Export from Journal, Sheet sizer and Cut path on up to three browsers.
        No subscription or {APP_NAME} account. Your photos stay in this browser.</p>
      {!config ? (
        <p className="unlock-note">Checkout and activation are off until the Polar sandbox is connected.
          No payment will be taken. Return to the free preview to export your work.</p>
      ) : (
        <>
          <p className="unlock-note">Polar sandbox only. Use test cards and keys. No real payment will be taken.</p>
          {saved ? (
            <div className="unlock-actions">
              <button className="primary" onClick={() => act("validate")} disabled={busy}>Check test key</button>
              <button onClick={() => act("deactivate")} disabled={busy}>Release this browser</button>
            </div>
          ) : (
            <>
              <a className="unlock-buy" href={config.checkout} target="_blank" rel="noopener noreferrer">Open test checkout ↗</a>
              <p>Come back to this tab after checkout. Copy your test licence key from Polar.
                This browser saves the key locally and checks it with Polar before each personal export.</p>
              <form autoComplete="off" onSubmit={(event) => { event.preventDefault(); void act("activate"); }}>
                <label htmlFor="unlock-key">Test licence key</label>
                <div className="unlock-actions">
                  <input ref={input} type="password" id="unlock-key" autoComplete="off"
                    maxLength={200} required disabled={busy} />
                  <button className="primary" disabled={busy}>Activate</button>
                </div>
              </form>
            </>
          )}
          <p><a href={config.portal} target="_blank" rel="noopener noreferrer">Find your key or manage browsers ↗</a></p>
          {busy && <p role="status">Checking with Polar…</p>}
          {notice && <p role="status">{notice}</p>}
          {error && <p role="alert">{error}</p>}
          {error && saved && <button disabled={busy} onClick={() => {
            try {
              if (saved.id === savedActivation(config)?.id) localStorage.removeItem(config.storage);
              setNotice("Saved key removed here. Use the portal to release any active slot.");
              setError("");
            } catch { setError("The browser blocked changes to site storage."); }
          }}>Forget local key only</button>}
        </>
      )}
      <button className="unlock-exit" disabled={busy} onClick={exit}>Return to free preview</button>
    </dialog>
  );
}
