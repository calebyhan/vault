import type { Metadata } from "next";
import { TabPage } from "@/components/layout/TabPage";
import { Amount } from "@/components/money/Amount";
import { AliasEditor, IncomeToggle, StreamStatus } from "@/components/recurring/RecurringControls";
import { formatCents } from "@/lib/finance/money";
import { shortDate } from "@/lib/format/date-key";
import { getRecurringView } from "@/lib/queries/recurring";
import { getSession } from "@/lib/supabase/server";
import type { RecurringView } from "@/lib/views/recurring";

export const metadata: Metadata = { title: "Recurring – Vault" };
export const dynamic = "force-dynamic";

async function loadView(): Promise<RecurringView | null> {
  const { supabase, user } = await getSession();
  if (!user) return null;
  return getRecurringView(supabase, user.id, new Date());
}

const money = (cents: number) => formatCents(cents, { dollars: true });
const whole = (cents: number) => formatCents(cents, { dollars: true, whole: true });

export default async function RecurringPage() {
  const view = await loadView();
  if (!view || (view.rows.length === 0 && view.income.every((m) => m.sources.length === 0))) {
    return <TabPage title="Recurring" intro="Subscriptions, bills and income show up here once a bank is linked." />;
  }

  return (
    <TabPage title="Recurring">
      <div className="page-columns">
        <section aria-labelledby="subscriptions-title" className="mt-6">
          <h2 id="subscriptions-title" className="sr-only">
            Subscriptions and bills
          </h2>
          <p className="text-wide text-[2rem] font-[760] leading-tight tabular-nums">
            {money(view.totals.monthlyCents)}
            <span className="text-body font-normal text-ink-soft"> a month</span>
          </p>
          <p className="mt-1 text-body text-ink-soft">{money(view.totals.yearlyCents)} a year, quiet streams left out</p>

          <ul className="mt-6 border-t border-rule">
            {view.rows.map((row) => (
              // A price-increase alert links here (#stream-…); the row it points at is marked while targeted.
              <li
                key={row.streamId}
                id={`stream-${row.streamId}`}
                className={`scroll-mt-6 border-b border-rule-soft py-4 target:-mx-3 target:rounded-xl target:bg-raised target:px-3 ${row.quiet ? "text-ink-soft" : ""}`}
              >
                <div className="flex items-baseline justify-between gap-4">
                  <p className="text-condensed min-w-0 truncate text-body">{row.label}</p>
                  <p className="text-body">
                    <Amount cents={row.lastCents} />
                  </p>
                </div>
                <div className="flex items-baseline justify-between gap-4 text-secondary text-ink-soft">
                  <p>{row.detail}</p>
                  {row.yearlyCents !== null && <p className="whitespace-nowrap tabular-nums">{money(row.yearlyCents)} a year</p>}
                </div>
                {row.flags.length > 0 && (
                  <p className="mt-1 text-secondary">
                    {row.flags.map((flag, i) => (
                      <span key={flag} className={flag.startsWith("Price up") ? "text-warn" : ""}>
                        {i > 0 ? ". " : ""}
                        {flag}
                      </span>
                    ))}
                  </p>
                )}
                <StreamStatus streamId={row.streamId} label={row.label} status={row.userStatus} />
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="income-title" className="page-side mt-12 border-t border-rule pt-6 wide:mt-6 wide:border-t-0 wide:pt-0">
          <h2 id="income-title" className="text-section font-semibold">
            Income
          </h2>
          <p className="mt-1 max-w-prose text-secondary text-ink-soft">
            Money that came in over the last three months, set against what was spent. Moves between your own accounts aren’t counted.
          </p>
          {view.income.map((month) => (
            <section key={month.month} aria-labelledby={`month-${month.month}`} className="mt-6">
              <div className="flex items-baseline justify-between gap-4">
                <h3 id={`month-${month.month}`} className="text-body font-semibold">
                  {month.label}
                </h3>
                <p className="text-secondary text-ink-soft tabular-nums">
                  {whole(month.incomeCents)} in, {whole(month.spendingCents)} spent
                </p>
              </div>
              {month.sources.length === 0 ? (
                <p className="mt-1 text-secondary text-ink-soft">No income this month.</p>
              ) : (
                <ul className="mt-2">
                  {month.sources.map((source) => (
                    <li key={`${month.month}-${source.merchantKey ?? source.label}`} className="border-b border-rule-soft py-2 last:border-b-0">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                        <p className="text-condensed min-w-0 truncate text-body">{source.label}</p>
                        {source.kind === "person" && source.merchantKey && (
                          <AliasEditor merchantKey={source.merchantKey} alias={source.alias} fallback={source.label} />
                        )}
                      </div>
                      <ul>
                        {source.deposits.map((d) => (
                          <li key={d.id} className="flex items-center justify-between gap-4 text-secondary">
                            <span className={d.counted ? "text-ink-soft" : "text-ink-soft line-through"}>
                              {shortDate(d.date)}, <span className="tabular-nums">+{formatCents(d.amountCents)}</span>
                              {!d.counted && <span className="sr-only"> (not counted as income)</span>}
                            </span>
                            <IncomeToggle txId={d.id} counted={d.counted} label={`${source.label} on ${shortDate(d.date)}`} />
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </section>
      </div>
    </TabPage>
  );
}
