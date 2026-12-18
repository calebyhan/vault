import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Home – Vault" };

// First-run state ("No items: Home shows only 'Link your first bank'").
// Safe to spend and the runway strip arrive in M3.
export default function HomePage() {
  return (
    <div className="page-shell">
      <p className="text-secondary text-ink-soft">Nothing synced yet</p>
      <h1 className="text-wide mt-7 text-[2.5rem] font-[820] leading-[1.05] tracking-[-0.02em]">Link your first bank</h1>
      <p className="mt-3 max-w-prose text-body text-ink-soft">
        Once a bank is linked, this is where you’ll see how much is safe to spend and how long it lasts.
      </p>
      <Link
        href="/accounts"
        className="mt-6 inline-flex min-h-11 items-center text-body font-medium text-intaglio underline decoration-1 underline-offset-4"
      >
        Go to Accounts
      </Link>
    </div>
  );
}
