"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { TABS, isActiveTab } from "./tabs";

export function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="app-sidebar fixed bottom-0 left-0 top-0 z-50 w-60 flex-col border-r border-rule px-5 py-10">
      <Link href="/home" className="text-wide px-3 text-[1.75rem] font-[820] leading-none tracking-[-0.02em] text-ink">
        Vault
      </Link>
      <nav aria-label="Primary" className="mt-10 flex flex-col gap-1">
        {TABS.map((tab) => {
          const active = isActiveTab(pathname, tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-11 items-center gap-3 rounded-lg px-3 text-body ${
                active ? "bg-nav font-semibold text-intaglio" : "text-ink-soft hover:text-ink"
              }`}
            >
              {tab.icon}
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
