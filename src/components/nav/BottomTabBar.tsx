"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BAR_TABS, isActiveTab } from "./tabs";

export function BottomTabBar() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Primary"
      className="app-bottom-tab-bar fixed bottom-0 left-0 right-0 z-40 border-t border-rule bg-nav"
      style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
    >
      <div
        className="flex items-stretch px-2 pt-1.5"
        style={{
          paddingLeft: "max(0.5rem, env(safe-area-inset-left, 0px))",
          paddingRight: "max(0.5rem, env(safe-area-inset-right, 0px))",
        }}
      >
        {BAR_TABS.map((tab) => {
          const active = isActiveTab(pathname, tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-[58px] flex-1 flex-col items-center justify-center gap-[3px] text-[11px] leading-none ${
                active ? "font-semibold text-intaglio" : "text-ink-soft"
              }`}
            >
              {tab.icon}
              {tab.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
