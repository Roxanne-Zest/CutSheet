import { lazy, Suspense, useState } from "react";
import type { ComponentType } from "react";

export function onDemand<P extends object, K extends string>(
  name: string, entry: K, load: () => Promise<Record<K, ComponentType<P>>>,
) {
  return function Deferred(props: P) {
    const [Panel, setPanel] = useState(createPanel);

    function createPanel() {
      return lazy<ComponentType<P>>(async () => {
        try {
          const panel = await load();
          return { default: panel[entry] };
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
