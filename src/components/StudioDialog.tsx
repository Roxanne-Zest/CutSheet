import { useEffect, useId, useRef } from "react";
import type { ReactNode } from "react";
import { Icon } from "./Icon";

export function StudioDialog({ title, onClose, children }: {
  title: string; onClose: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className="studio-dialog" aria-labelledby={heading}
      onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <section>
        <button className="ghost dialog-close" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
        <h2 id={heading}>{title}</h2>
        {children}
      </section>
    </dialog>
  );
}
