// Vault's tabs (UI and navigation), shared by the tab bar, sidebar and transitions. A phone's bar holds
// five, so Settings is in the sidebar only; on a phone it's the gear on Accounts.

export interface Tab {
  href: string;
  label: string;
  icon: React.ReactNode;
}

const iconProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.7,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  className: "size-6",
  "aria-hidden": true,
};

const SettingsIcon = (
  <svg {...iconProps}>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1" />
  </svg>
);

export const SETTINGS_TAB: Tab = { href: "/settings", label: "Settings", icon: SettingsIcon };

/** The phone's tab bar. */
export const BAR_TABS: Tab[] = [
  {
    href: "/home",
    label: "Home",
    icon: (
      <svg {...iconProps}>
        <path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z" />
      </svg>
    ),
  },
  {
    href: "/activity",
    label: "Activity",
    icon: (
      <svg {...iconProps}>
        <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />
      </svg>
    ),
  },
  {
    href: "/spending",
    label: "Spending",
    icon: (
      <svg {...iconProps}>
        <path d="M4 20h16M6.5 16v-5M12 16V5M17.5 16V9" />
      </svg>
    ),
  },
  {
    href: "/recurring",
    label: "Recurring",
    icon: (
      <svg {...iconProps}>
        <path d="M17 2l3 3-3 3" />
        <path d="M4 11V9a4 4 0 0 1 4-4h12" />
        <path d="M7 22l-3-3 3-3" />
        <path d="M20 13v2a4 4 0 0 1-4 4H4" />
      </svg>
    ),
  },
  {
    href: "/accounts",
    label: "Accounts",
    icon: (
      <svg {...iconProps}>
        <path d="M3 10l9-6 9 6" />
        <path d="M5 10v8M10 10v8M14 10v8M19 10v8M3 20h18" />
      </svg>
    ),
  },
];

/** Every tab, as the sidebar shows them. */
export const TABS: Tab[] = [...BAR_TABS, SETTINGS_TAB];

export function isActiveTab(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
