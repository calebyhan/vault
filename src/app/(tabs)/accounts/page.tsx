import type { Metadata } from "next";
import { LinkInstitution, ReconnectButton, SyncNowButton } from "@/components/accounts/AccountActions";
import { TabPage } from "@/components/layout/TabPage";
import { Amount } from "@/components/money/Amount";
import { getAccountsFinance, getAccountsView } from "@/lib/queries/accounts";
import type { CardView } from "@/lib/views/accounts-finance";
import { getSession } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Accounts – Vault" };
export const dynamic = "force-dynamic";

// M1 scope: connection health, balances by institution, the slot meter, Sync now and linking.
// The net worth block and card utilization bars arrive with lib/finance in M3.

async function loadView() {
  const { supabase, user } = await getSession();
  const now = new Date();
  const [view, finance] = await Promise.all([
    getAccountsView(supabase, now.getTime()),
    user ? getAccountsFinance(supabase, user.id, now) : Promise.resolve(null),
  ]);
  return { view, finance };
}

/** Utilization against the limit, with a tick at the alert threshold. Warn only near statement close. */
function CardState({ card }: { card: CardView }) {
  return (
    <div className="mt-1">
      {card.utilizationPct !== null && (
        <div aria-hidden="true" className="relative mt-1 h-1.5 w-40 max-w-full overflow-hidden rounded-full bg-tick-empty">
          <div className={`h-full rounded-full ${card.warn ? "bg-warn" : "bg-intaglio"}`} style={{ width: `${Math.min(100, card.utilizationPct)}%` }} />
          <span className="absolute top-0 h-full w-px bg-ink-soft" style={{ left: `${card.thresholdPct}%` }} />
        </div>
      )}
      <p className={`text-secondary ${card.overdue ? "text-alert" : card.warn ? "text-warn" : "text-ink-soft"}`}>
        {[card.utilizationPct !== null ? `${card.utilizationPct}% of limit used` : null, card.statement].filter(Boolean).join(". ")}
        {card.warn ? ". Statement closes soon" : ""}
      </p>
    </div>
  );
}

export default async function AccountsPage() {
  const { view, finance } = await loadView();

  return (
    <TabPage title="Accounts" intro={view.institutions.length === 0 ? "No banks linked yet." : undefined}>
      {finance && view.institutions.length > 0 && (
        <section aria-labelledby="net-worth-title" className="mt-6">
          <h2 id="net-worth-title" className="text-secondary text-ink-soft">
            Net worth
          </h2>
          <p className="text-wide text-[2.5rem] font-[760] leading-tight tabular-nums">{finance.netWorth.headline}</p>
          <p className="text-secondary text-ink-soft">{finance.netWorth.change}</p>
          <ul className="mt-4 max-w-sm">
            {finance.netWorth.rows.map((row) => (
              <li key={row.label} className="flex items-baseline justify-between gap-4 py-1 text-body">
                <span>{row.label}</span>
                <Amount cents={row.cents} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {view.banners.length > 0 && (
        <section aria-label="Connection health" className="mt-8 flex flex-col gap-3">
          {view.banners.map((banner) => (
            <div key={banner.key} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rule bg-raised px-4 py-3">
              <p className={`text-body ${banner.action === "repair" ? "text-alert" : ""}`}>{banner.text}</p>
              {banner.action && (
                <ReconnectButton itemId={banner.itemId} institution={banner.institution} addAccounts={banner.action === "add"} />
              )}
            </div>
          ))}
        </section>
      )}

      {view.institutions.map((inst) => (
        <section key={inst.id} aria-labelledby={`inst-${inst.id}`} className="mt-10 border-t border-rule pt-6">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id={`inst-${inst.id}`} className="text-section font-semibold">
              {inst.name}
            </h2>
            <p className={`text-secondary ${inst.needsRepair ? "text-alert" : "text-ink-soft"}`}>{inst.syncState}</p>
          </div>
          <ul className="mt-3 flex flex-col">
            {inst.accounts.map((account) => {
              const card = finance?.cards.get(account.id);
              return (
                <li key={account.id} className="flex items-baseline justify-between gap-4 border-b border-rule-soft py-3 last:border-b-0">
                  <div className="min-w-0">
                    <p className="text-condensed truncate text-body">{account.label}</p>
                    {account.spendingCash && <p className="text-secondary text-ink-soft">Counts toward safe to spend</p>}
                    {card && <CardState card={card} />}
                  </div>
                  <p className="text-body">
                    {/* Cards show what's owed including pending charges, matching Home's "owed on cards". */}
                    <Amount cents={card ? -card.owedCents : account.balanceCents} />
                  </p>
                </li>
              );
            })}
            {inst.hiddenCount > 0 && (
              <li className="py-3 text-secondary text-ink-soft">
                {inst.hiddenCount} hidden account{inst.hiddenCount === 1 ? "" : "s"}
              </li>
            )}
          </ul>
        </section>
      ))}

      <section aria-label="Connections" className="mt-10 border-t border-rule pt-6">
        <p className="text-secondary text-ink-soft">{view.slot.meter}</p>
        <div className="mt-4 flex flex-wrap items-start gap-3">
          {view.institutions.length > 0 && (
            <div>
              <SyncNowButton />
            </div>
          )}
          <div>
            <LinkInstitution confirm={view.slot.confirm} refusal={view.slot.allowed ? null : view.slot.reason} />
          </div>
        </div>
      </section>
    </TabPage>
  );
}
