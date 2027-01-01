import { useRef, useState } from "react";
import type { Asset, Project } from "../types";
import { modules } from "../lib/deferred";
import { Icon } from "./Icon";

const BACKUP_EXTENSION = ".snipplace";

type Props = {
  project: Project;
  assets: Asset[];
  onBusy: (busy: boolean) => void;
  beforeRestore: () => Promise<boolean>;
  onRestore: (copy: Project) => Promise<void>;
};

export function JournalTransfer({ project, assets, onBusy, beforeRestore, onRestore }: Props) {
  const picker = useRef<HTMLInputElement>(null);
  const working = useRef(false);
  const [file, setFile] = useState<File>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function transfer(source?: File) {
    if (working.current) return;
    working.current = true;
    onBusy(true);
    setError("");
    setMessage(source ? "Checking your backup…" : "Collecting your photos…");
    try {
      const { createJournalBackup, restoreJournalBackup } = await modules.backup().catch(() => {
        throw new Error("Couldn’t load the backup tools. Check your connection and try again.");
      });
      if (source) {
        // Commit the current tab's edits before creating or opening another journal.
        if (!(await beforeRestore())) throw new Error("Save your current changes before restoring a journal.");
        const restored = await restoreJournalBackup(source);
        await onRestore(restored);
        return;
      }
      // Allow rescue of an unsaved in-memory journal even when storage is full.
      const blob = await createJournalBackup(project, assets);
      const url = URL.createObjectURL(blob);
      try {
        const link = document.createElement("a");
        link.href = url;
        link.download = (project.name.trim().replace(/[^\p{L}\p{N}_-]+/gu, "-") || "Journal") + BACKUP_EXTENSION;
        link.click();
        setMessage(`Check your downloads for the ${BACKUP_EXTENSION} file. Keep it somewhere private.`);
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    } catch (e) {
      setMessage("");
      setError(e instanceof Error ? e.message : "Couldn’t finish. Your current journal is still open.");
    } finally {
      working.current = false;
      onBusy(false);
    }
  }

  return (
    <div className="journal-transfer">
      <h3>Backup and restore</h3>
      <p className="hint">Save this journal with its original photos and the latest “Just added” batch.
        Other photos in the shared tray stay in this browser.</p>
      <input type="file" accept={`${BACKUP_EXTENSION},.littlerule`} ref={picker} hidden aria-label="Journal backup file"
        onChange={(e) => {
          const chosen = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (!chosen) return;
          setFile(chosen);
          setError("");
          setMessage("");
        }} />
      {file ? <>
        <p>Open <strong>{file.name}</strong> as a new journal? Your existing journals stay intact.
          You’ll need a fresh PDF for the cut guide.</p>
        <div className="row wrap">
          <button className="primary" onClick={() => void transfer(file)}>Restore as a copy</button>
          <button onClick={() => { setFile(undefined); setError(""); setMessage(""); }}>Cancel</button>
        </div>
      </> : <div className="row wrap">
        <button onClick={() => void transfer()}><Icon name="download" /> Back up journal</button>
        <button onClick={() => picker.current?.click()}>Restore backup</button>
      </div>}
      {message && <p className="hint" role="status">{message}</p>}
      {error && <p className="warn" role="alert">{error}</p>}
    </div>
  );
}
