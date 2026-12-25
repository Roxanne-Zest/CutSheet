import { lazy, Suspense, useState } from "react";
import type { ComponentType } from "react";

// Some browsers cache a failed import for the lifetime of the page. Retry
// the same hashed entry Vite preloaded with a fresh URL, without reloading
// the page (which would discard the other panels' unsaved edits).
function retryUrl(entry: string) {
  const pattern = new RegExp(`^/assets/${entry}-[\\w-]+\\.js$`);
  for (const link of document.head.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]')) {
    const url = new URL(link.href);
    if (url.origin === location.origin && pattern.test(url.pathname)) {
      url.searchParams.set("retry", String(Date.now()));
      return url.href;
    }
  }
}

export function onDemand<P extends object, K extends string>(
  name: string, entry: K, load: () => Promise<Record<K, ComponentType<P>>>,
) {
  return function Deferred(props: P) {
    const [Panel, setPanel] = useState(() => createPanel(false));

    function createPanel(retry: boolean) {
      return lazy<ComponentType<P>>(async () => {
        try {
          const url = retry && import.meta.env.PROD && retryUrl(entry);
          const panel = url ? await import(/* @vite-ignore */ url) : await load();
          return { default: panel[entry] };
        } catch {
          return { default: () => (
            <div className="tool-message" role="alert">
              <p>Couldn’t open {name}. Check your connection and try again.</p>
              <button onClick={() => setPanel(() => createPanel(true))}>Try again</button>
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
