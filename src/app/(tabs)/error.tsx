"use client";

import { usePathname } from "next/navigation";
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import { isActiveTab, TABS } from "@/components/nav/tabs";
import { tabErrorView } from "@/lib/views/tab-error";

const subscribe = (onChange: () => void) => {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
};

/**
 * Every tab's error boundary (plan: M5). It sits inside the tabs layout, so the tab bar stays and
 * the other tabs still work. Server errors arrive with only a digest; the message never reaches the page.
 */
export default function TabError({ error, retry }: { error: unknown; retry: () => void }) {
  const pathname = usePathname();
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  const tab = TABS.find((t) => isActiveTab(pathname, t.href))?.label ?? null;
  const view = tabErrorView({ tab, online, error });

  useEffect(() => {
    console.error(error);
  }, [error]);

  // Offline: try again by itself once the connection is back. One listener while offline,
  // whatever `retry`'s identity does between renders.
  const retryNow = useEffectEvent(() => retry());
  useEffect(() => {
    if (!view.retryOnReconnect) return;
    const onOnline = () => retryNow();
    window.addEventListener("online", onOnline, { once: true });
    return () => window.removeEventListener("online", onOnline);
  }, [view.retryOnReconnect]);

  return (
    <div className="page-shell">
      <h1 className="text-wide text-[2rem] font-[760] leading-tight tracking-[-0.01em]">{view.title}</h1>
      <section role="alert" aria-labelledby="tab-error-heading" className="mt-8 border-t border-rule pt-6">
        <h2 id="tab-error-heading" className="text-section font-semibold">
          {view.heading}
        </h2>
        <p className="mt-2 max-w-prose text-body text-ink-soft">{view.body}</p>
        <button
          type="button"
          onClick={retry}
          className="mt-5 inline-flex min-h-11 items-center justify-center rounded-[10px] border border-button-edge bg-raised px-4 text-secondary font-medium"
        >
          Try again
        </button>
        {view.reference && <p className="mt-4 text-caption text-ink-soft">Reference {view.reference}</p>}
      </section>
    </div>
  );
}
