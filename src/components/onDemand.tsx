import { lazy, Suspense, useState } from "react";
import type { ComponentType } from "react";

/**
 * Scope loading to the requested panel. A failed lazy import is cached by
 * React, so retry with a fresh lazy component, leaving other editors mounted.
 */
export function onDemand<P extends object>(name: string, load: () => Promise<ComponentType<P>>) {
  return function Deferred(props: P) {
    const [Panel, setPanel] = useState(createPanel);

    function createPanel() {
      return lazy<ComponentType<P>>(async () => {
        try {
          return { default: await load() };
        } catch {
          return { default: () => (
            <div className="tool-message" role="alert">
              <p>Couldn’t open {name}. Check your connection and try again.</p>
              <button onClick={() => setPanel(createPanel)}>Try again</button>
            </div>
          ) };
        }
      });
    }

    return (
      <Suspense fallback={<div className="tool-message" role="status">Opening {name}…</div>}>
        <Panel {...props} />
      </Suspense>
    );
  };
}
