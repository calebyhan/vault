import Link from "next/link";

// A tab's title and one line of context. Sections sit on the paper, no card around them.
export function TabPage({
  title,
  intro,
  back,
  action,
  children,
}: {
  title: string;
  intro?: string;
  /** The page this one sits under. `phoneOnly` when the desktop sidebar already leads there. */
  back?: { href: string; label: string; phoneOnly?: boolean };
  /** One control beside the title. */
  action?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="page-shell">
      {back && (
        <Link href={back.href} className={`-mt-3 min-h-11 items-center text-secondary font-medium text-intaglio ${back.phoneOnly ? "app-phone-only" : "flex w-fit"}`}>
          <span aria-hidden="true" className="mr-1">
            ‹
          </span>
          {back.label}
        </Link>
      )}
      <div className="flex items-start justify-between gap-4">
        <h1 className="text-wide min-w-0 text-[2rem] font-[760] leading-tight tracking-[-0.01em] [overflow-wrap:anywhere]">{title}</h1>
        {action}
      </div>
      {intro && <p className="mt-2 max-w-prose text-body text-ink-soft">{intro}</p>}
      {children}
    </div>
  );
}
