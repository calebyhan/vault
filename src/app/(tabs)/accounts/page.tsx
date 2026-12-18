import type { Metadata } from "next";
import { LinkInstitution, ReconnectButton, SyncNowButton } from "@/components/accounts/AccountActions";
import { TabPage } from "@/components/layout/TabPage";
import { splitCents } from "@/lib/finance/money";
import { getAccountsView } from "@/lib/queries/accounts";
import { getSession } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Accounts – Vault" };
export const dynamic = "force-dynamic";

// M1 scope: connection health, balances by institution, the slot meter, Sync now and linking.
// The net worth block and card utilization bars arrive with lib/finance in M3.

function Amount({ cents }: { cents: number | null }) {
  if (cents === null) return <span className="text-ink-soft">—</span>;
  const { whole, cents: fraction, negative } = splitCents(cents);
  return (
    <span className="whitespace-nowrap">
      {negative ? "\u2212" : ""}
      {whole}
      <span className="text-ink-soft">{fraction}</span>
    </span>
  );
}

async function loadView() {
  const { supabase } = await getSession();
  return getAccountsView(supabase, Date.now());
}

export default async function AccountsPage() {
  const view = await loadView();

  return (
    <TabPage title="Accounts" intro={view.institutions.length === 0 ? "No banks linked yet." : undefined}>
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
            {inst.accounts.map((account) => (
              <li key={account.id} className="flex items-baseline justify-between gap-4 border-b border-rule-soft py-3 last:border-b-0">
                <div className="min-w-0">
                  <p className="text-condensed truncate text-body">{account.label}</p>
                  {account.spendingCash && <p className="text-secondary text-ink-soft">Counts toward safe to spend</p>}
                </div>
                <p className="text-body">
                  <Amount cents={account.balanceCents} />
                </p>
              </li>
            ))}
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
