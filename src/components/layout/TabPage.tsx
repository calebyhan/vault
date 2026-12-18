// A tab's title and one line of context. Sections sit on the paper, no card around them.
export function TabPage({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="page-shell">
      <h1 className="text-wide text-[2rem] font-[760] leading-tight tracking-[-0.01em]">{title}</h1>
      {intro && <p className="mt-2 max-w-prose text-body text-ink-soft">{intro}</p>}
      {children}
    </div>
  );
}
