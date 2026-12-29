import type { Metadata } from "next";
import Link from "next/link";
import { LineChart } from "@/components/charts/LineChart";
import { MonthBars } from "@/components/charts/MonthBars";
import { TabPage } from "@/components/layout/TabPage";
import { Amount } from "@/components/money/Amount";
import { formatCents } from "@/lib/finance/money";
import { monthTitle, parseMonth } from "@/lib/months";
import { getSpendingView } from "@/lib/queries/spending";
import { getSession } from "@/lib/supabase/server";
import type { CategoryRow, MerchantRow, SpendingView } from "@/lib/views/spending";

export const metadata: Metadata = { title: "Spending – Vault" };
export const dynamic = "force-dynamic";

const LINK = "inline-flex min-h-11 items-center text-body font-medium text-intaglio underline decoration-1 underline-offset-4";

function Step({ month, glyph }: { month: string | null; glyph: string }) {
  if (!month) return <span aria-hidden="true" className="size-11" />;
  return (
    <Link href={`/spending?month=${month}`} aria-label={monthTitle(month)} className="inline-flex size-11 items-center justify-center rounded-[10px] border border-button-edge bg-raised text-section leading-none">
      <span aria-hidden="true">{glyph}</span>
    </Link>
  );
}

function MonthHeader({ view }: { view: SpendingView }) {
  return (
    <section aria-label={view.title} className="mt-5">
      <nav aria-label="Month" className="flex max-w-sm items-center justify-between gap-3">
        <Step month={view.prev} glyph="‹" />
        <p className="text-section font-semibold">{view.title}</p>
        <Step month={view.next} glyph="›" />
      </nav>
      <p className="text-wide mt-5 text-[2.5rem] font-[760] leading-tight">{formatCents(view.spentCents, { dollars: true, whole: true })}</p>
      <p className="text-body text-ink-soft">{view.compare}</p>
    </section>
  );
}

/** Ranked bars: every category on one baseline, the largest full width. Each row opens its charges. */
function Categories({ rows }: { rows: CategoryRow[] }) {
  return (
    <ul className="mt-2">
      {rows.map((row) => (
        <li key={row.group} className="border-b border-rule-soft last:border-b-0">
          <Link href={row.href} className="block py-3">
            <span className="flex items-baseline justify-between gap-4 text-body">
              <span className="text-condensed min-w-0 truncate">{row.label}</span>
              <span className="sr-only">,</span>
              <Amount cents={row.cents} />
            </span>
            {row.share > 0 && (
              <span aria-hidden="true" className="mt-1.5 block h-2 min-w-[2px] rounded-r-[4px] bg-intaglio" style={{ width: `${row.share * 100}%` }} />
            )}
            {row.note && (
              <span className="mt-1 block text-secondary text-ink-soft">
                <span className="sr-only">, </span>
                {row.note}
              </span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Merchants({ rows }: { rows: MerchantRow[] }) {
  return (
    <ul className="mt-2">
      {rows.map((row) => {
        const content = (
          <span className="flex items-baseline justify-between gap-4 py-3">
            <span className="min-w-0">
              <span className="text-condensed block truncate text-body">
                {row.label}
                <span className="sr-only">,</span>
              </span>
              <span className="block text-secondary text-ink-soft">
                {row.note}
                <span className="sr-only">,</span>
              </span>
            </span>
            <span className="text-body">
              <Amount cents={row.cents} />
            </span>
          </span>
        );
        return (
          <li key={row.key} className="border-b border-rule-soft last:border-b-0">
            {row.href ? <Link href={row.href}>{content}</Link> : content}
          </li>
        );
      })}
    </ul>
  );
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function SpendingPage({ searchParams }: { searchParams: SearchParams }) {
  const asked = parseMonth((await searchParams).month);
  const { supabase, user } = await getSession();
  const view = user ? await getSpendingView(supabase, user.id, asked, new Date()) : null;
  if (!view) return <TabPage title="Spending" intro="Where your money goes shows up here once a bank is linked and synced." />;

  const merchants = view.merchants.length > 0 && (
    <section aria-labelledby="merchants-title" className="mt-10 border-t border-rule pt-6">
      <h2 id="merchants-title" className="text-section font-semibold">
        Top merchants
      </h2>
      <Merchants rows={view.merchants} />
    </section>
  );
  const trend = view.trend && (
    <section aria-labelledby="trend-title" className="mt-10 border-t border-rule pt-6">
      <h2 id="trend-title" className="text-section font-semibold">
        Month by month
      </h2>
      <div className="mt-3">
        <MonthBars key={view.month} label="Spending month by month" months={view.trend.months} groups={view.trend.groups} month={view.month} linkMonths />
      </div>
    </section>
  );

  return (
    <TabPage title="Spending">
      <MonthHeader view={view} />

      {view.categories.length === 0 ? (
        <>
          <p className="mt-8 text-body text-ink-soft">Nothing spent this month.</p>
          {merchants}
          {trend}
        </>
      ) : (
        <div className="page-columns">
          <section aria-labelledby="pace-title" className="mt-10 border-t border-rule pt-6">
            <h2 id="pace-title" className="text-section font-semibold">
              Day by day
            </h2>
            <div className="mt-2">
              <LineChart key={view.month} label={`Spending through ${view.title}, day by day`} valueName="Spent" data={view.pace} />
            </div>
          </section>

          <div className="page-side">
            <section aria-labelledby="categories-title" className="mt-10 border-t border-rule pt-6">
              <h2 id="categories-title" className="text-section font-semibold">
                Categories
              </h2>
              <Categories rows={view.categories} />
              <Link href={view.activityHref} className={LINK}>
                See every transaction
              </Link>
            </section>
            {merchants}
          </div>

          {trend}
        </div>
      )}
    </TabPage>
  );
}
