"use client";

import "./globals.css";
import { monaSans } from "./fonts";

/** Errors in the root layout itself (rare: it holds no data). It replaces the whole document, so it brings its own. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en" className={monaSans.variable}>
      <body className="bg-ground font-sans text-ink antialiased">
        <title>Vault</title>
        <main className="page-shell">
          <h1 className="text-wide text-[2rem] font-[760] leading-tight">Vault couldn’t start</h1>
          <p className="mt-2 max-w-prose text-body text-ink-soft">Something went wrong loading the app. Trying again usually fixes it.</p>
          <button
            type="button"
            onClick={retry}
            className="mt-5 inline-flex min-h-11 items-center justify-center rounded-[10px] border border-button-edge bg-raised px-4 text-secondary font-medium"
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
