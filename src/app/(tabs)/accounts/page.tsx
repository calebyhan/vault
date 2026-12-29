import type { Metadata } from "next";
import Link from "next/link";
import { LinkInstitution, ReconnectButton, SyncNowButton } from "@/components/accounts/AccountActions";
import { AccountRowButton, AccountSheet, OpenSheetOnArrival } from "@/components/accounts/AccountSheet";
import { LineChart } from "@/components/charts/LineChart";
import { TabPage } from "@/components/layout/TabPage";
import { Amount } from "@/components/money/Amount";
import { SETTINGS_TAB } from "@/components/nav/tabs";
import { getAccountDetails, getAccountsFinance, getAccountsView, type AccountDetails, type AccountsView } from "@/lib/queries/accounts";
import type { CardView } from "@/lib/views/accounts-finance";
import { getSession } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Accounts – Vault" };
export const dynamic = "force-dynamic";

// Net worth, connection health, balances by institution with card state, account sheets,
// the slot meter, Sync now and linking. Alerts about a card open its sheet with ?account=.

async function loadView() {
  const { supabase, user } = await getSession();
  const now = new Date();
  const [view, finance, details] = await Promise.all([
    getAccountsView(supabase, now.getTime()),
    user ? getAccountsFinance(supabase, user.id, now) : Promise.resolve(null),
    user ? getAccountDetails(supabase, user.id, now) : Promise.resolve(null),
  ]);
  return { view, finance, details };
}

/** Utilization against the limit, with a tick at the alert threshold. Warn only near statement close. Spans: it sits inside the row's button. */
function CardState({ card }: { card: CardView }) {
  return (
    <span className="mt-1 block">
      {card.utilizationPct !== null && (
        <span aria-hidden="true" className="relative mt-1 block h-1.5 w-40 max-w-full overflow-hidden rounded-full bg-tick-empty">
          <span className={`block h-full rounded-full ${card.warn ? "bg-warn" : "bg-intaglio"}`} style={{ width: `${Math.min(100, card.utilizationPct)}%` }} />
          <span className="absolute top-0 h-full w-px bg-ink-soft" style={{ left: `${card.thresholdPct}%` }} />
        </span>
      )}
      <span className={`block text-secondary ${card.overdue ? "text-alert" : card.warn ? "text-warn" : "text-ink-soft"}`}>
        {[card.utilizationPct !== null ? `${card.utilizationPct}% of limit used` : null, card.statement].filter(Boolean).join(". ")}
        {card.warn ? ". Statement closes soon" : ""}
      </span>
    </span>
  );
}

type Row = AccountsView["institutions"][number]["accounts"][number];

/** One account row, as the button that opens its sheet. */
function AccountRow({ account, card, details }: { account: Row; card: CardView | undefined; details: AccountDetails | undefined }) {
  const content = (
    <span className="flex items-baseline justify-between gap-4">
      <span className="min-w-0">
        <span className="text-condensed block truncate text-body">{account.label}</span>
        {account.spendingCash && <span className="block text-secondary text-ink-soft">Counts toward safe to spend</span>}
        {card && <CardState card={card} />}
        {details?.holdings && details.holdings.count > 0 && (
          <span className="block text-secondary text-ink-soft">
            {details.holdings.count} holding{details.holdings.count === 1 ? "" : "s"}
          </span>
        )}
      </span>
      <span className="text-body">
        {/* Cards show what's owed including pending charges, matching Home's "owed on cards". */}
        <Amount cents={card ? -card.owedCents : account.balanceCents} />
      </span>
    </span>
  );
  if (!details) return <div className="py-3">{content}</div>;
  return <AccountRowButton accountId={account.id}>{content}</AccountRowButton>;
}

/** The phone's way to Settings, which has no place in its tab bar. */
function SettingsLink() {
  return (
    <Link href={SETTINGS_TAB.href} aria-label={SETTINGS_TAB.label} className="app-phone-only -mr-2.5 size-11 shrink-0 items-center justify-center text-ink-soft">
      {SETTINGS_TAB.icon}
    </Link>
  );
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AccountsPage({ searchParams }: { searchParams: SearchParams }) {
  const [{ view, finance, details }, params] = await Promise.all([loadView(), searchParams]);
  const asked = typeof params.account === "string" ? params.account : null;
  // Only an account that has a sheet here; anything else in the URL is ignored.
  const arriveAt = asked && details?.has(asked) ? asked : null;

  return (
    <TabPage title="Accounts" action={<SettingsLink />} intro={view.institutions.length === 0 ? "No banks linked yet." : undefined}>
      <div className={view.institutions.length > 0 ? "page-columns" : undefined}>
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
            {finance.history && (
              <div className="mt-6">
                <LineChart label="Net worth over time" valueName="Net worth" data={finance.history} />
              </div>
            )}
          </section>
        )}
        <div className="page-side">
          {view.banners.length > 0 && (
            <section aria-label="Connection health" className="mt-8 flex flex-col gap-3 wide:mt-6">
              {view.banners.map((banner) => (
                <div key={banner.key} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rule bg-raised px-4 py-3">
                  <p className={`text-body ${banner.action === "repair" ? "text-alert" : ""}`}>{banner.text}</p>
                  {banner.action && (
                    <ReconnectButton itemId={banner.itemId} institution={banner.institution} addAccounts={banner.action === "add"} renew={banner.action === "renew"} />
                  )}
                </div>
              ))}
            </section>
          )}

          {view.institutions.map((inst) => (
            <section key={inst.id} aria-labelledby={`inst-${inst.id}`} className="mt-10 border-t border-rule pt-6 wide:first:mt-6 wide:first:border-t-0 wide:first:pt-0">
              <div className="flex items-baseline justify-between gap-4">
                <h2 id={`inst-${inst.id}`} className="text-section font-semibold">
                  {inst.name}
                </h2>
                <p className={`text-secondary ${inst.needsRepair ? "text-alert" : "text-ink-soft"}`}>{inst.syncState}</p>
              </div>
              <ul className="mt-3 flex flex-col">
                {inst.accounts.map((account) => (
                  <li key={account.id} className="border-b border-rule-soft last:border-b-0">
                    <AccountRow account={account} card={finance?.cards.get(account.id)} details={details?.get(account.id)} />
                  </li>
                ))}
                {inst.hiddenCount > 0 && (
                  <li>
                    <details>
                      <summary className="min-h-11 cursor-pointer py-3 text-secondary text-ink-soft">
                        {inst.hiddenCount} hidden account{inst.hiddenCount === 1 ? "" : "s"}
                      </summary>
                      <ul>
                        {inst.hidden.map((account) => (
                          <li key={account.id} className="border-b border-rule-soft last:border-b-0">
                            <AccountRow account={account} card={undefined} details={details?.get(account.id)} />
                          </li>
                        ))}
                      </ul>
                    </details>
                  </li>
                )}
              </ul>
            </section>
          ))}
        </div>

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
      </div>

      {/* Every account's sheet, in one stable list (see AccountSheet). */}
      {details &&
        view.institutions
          .flatMap((inst) => [...inst.accounts.map((a) => ({ a, hidden: false })), ...inst.hidden.map((a) => ({ a, hidden: true }))])
          .sort((x, y) => x.a.id.localeCompare(y.a.id))
          .map(({ a, hidden }) => {
            const d = details.get(a.id);
            return d ? <AccountSheet key={a.id} accountId={a.id} label={a.label} mask={a.mask} spendingCash={a.spendingCash} hidden={hidden} details={d} /> : null;
          })}

      {arriveAt && <OpenSheetOnArrival accountId={arriveAt} />}
    </TabPage>
  );
}
