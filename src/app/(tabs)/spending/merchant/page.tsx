import type { Metadata } from "next";
import Link from "next/link";
import { MonthBars } from "@/components/charts/MonthBars";
import { TabPage } from "@/components/layout/TabPage";
import { formatCents } from "@/lib/finance/money";
import { getMerchantView } from "@/lib/queries/spending";
import { getSession } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Merchant – Vault" };
export const dynamic = "force-dynamic";

const LINK = "inline-flex min-h-11 items-center text-body font-medium text-intaglio underline decoration-1 underline-offset-4";
const money = (cents: number) => formatCents(cents, { dollars: true });

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** One merchant over time (plan: Spending → Merchants). `?m=` is its merchant_key. */
export default async function MerchantPage({ searchParams }: { searchParams: SearchParams }) {
  const { m } = await searchParams;
  const key = typeof m === "string" ? m.trim().slice(0, 100) : "";
  const { supabase, user } = await getSession();
  const view = user && key ? await getMerchantView(supabase, user.id, key, new Date()) : null;

  if (!view) {
    return (
      <TabPage title="Merchant" back={{ href: "/spending", label: "Spending" }} intro="Nothing spent there.">
        <Link href="/spending" className={`mt-4 ${LINK}`}>
          Go to Spending
        </Link>
      </TabPage>
    );
  }

  const facts = [
    ["Charges", String(view.count)],
    ["Average charge", money(view.averageCents)],
    ["Last charge", view.last],
  ];
  return (
    <TabPage title={view.name} back={{ href: "/spending", label: "Spending" }}>
      <div className="page-columns">
        <section aria-label="Total" className="mt-5">
          <p className="text-wide text-[2.5rem] font-[760] leading-tight">{money(view.totalCents)}</p>
          <p className="text-body text-ink-soft">{view.since}</p>
          <dl className="mt-4 max-w-sm text-body">
            {facts.map(([term, value]) => (
              <div key={term} className="flex items-baseline justify-between gap-4 border-b border-rule-soft py-2 last:border-b-0">
                <dt className="text-ink-soft">{term}</dt>
                <dd className="tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <Link href={view.activityHref} className={`mt-2 ${LINK}`}>
            See all charges
          </Link>
        </section>

        <section aria-labelledby="merchant-months-title" className="page-side mt-10 border-t border-rule pt-6 wide:mt-5 wide:border-t-0 wide:pt-0">
          <h2 id="merchant-months-title" className="text-section font-semibold">
            Month by month
          </h2>
          <div className="mt-3">
            <MonthBars label={`${view.name} month by month`} months={view.months} />
          </div>
        </section>
      </div>
    </TabPage>
  );
}
