import type { Metadata } from "next";
import { TabPage } from "@/components/layout/TabPage";
import { AlertTypeToggles, SettingsForm, SpendingCashToggles, type SettingsValues } from "@/components/settings/MoneySettings";
import { PushSettings } from "@/components/settings/PushSettings";
import { alertPushesEnabled } from "@/lib/env";
import { toCents } from "@/lib/finance/money";
import { SignOutButton } from "@/components/settings/SignOutButton";
import { getSession } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Settings – Vault" };
export const dynamic = "force-dynamic";

const EXPORT_LINK = "inline-flex min-h-11 items-center justify-center rounded-[10px] border border-button-edge bg-raised px-4 text-secondary font-medium";

const ALERT_COLUMNS = ["statement_due", "high_utilization", "price_increase", "large_charge", "possible_duplicate", "refund_overdue", "connection_broken", "consent_expiring", "snapshot_missed", "weekly_recap"];

/** Postgres numeric → the form's "200.00" without float rounding. */
function amount(value: unknown, fallback: string): string {
  const cents = toCents(value as number | string | null);
  return cents === null ? fallback : `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

async function loadSettings() {
  const { supabase, user } = await getSession();
  if (!user) return null;
  const [prefs, subscriptions, settings, accounts] = await Promise.all([
    supabase.from("notification_preferences").select("*").eq("user_id", user.id).maybeSingle(),
    supabase.from("push_subscriptions").select("id", { count: "exact", head: true }).eq("user_id", user.id),
    supabase.from("settings").select("*").eq("user_id", user.id).maybeSingle(),
    supabase
      .from("accounts")
      .select("id, name, display_name, mask, is_spending_cash, plaid_items!inner(institution_name, status)")
      .eq("user_id", user.id)
      .eq("type", "depository")
      .neq("plaid_items.status", "revoked")
      .order("name"),
  ]);
  const s = settings.data as Record<string, unknown> | null;
  const values: SettingsValues = {
    buffer: amount(s?.safe_to_spend_buffer, "200.00"),
    billsHorizonDays: String(s?.bills_horizon_days ?? 30),
    nextIncomeDate: (s?.next_income_date as string | null) ?? "",
    largeCharge: amount(s?.large_charge_amount, "250.00"),
    medianMultiple: String(s?.large_charge_median_multiple ?? 3),
    utilizationPct: String(s?.utilization_alert_pct ?? 30),
    quietStart: String(s?.quiet_hours_start ?? "22:00").slice(0, 5),
    quietEnd: String(s?.quiet_hours_end ?? "08:00").slice(0, 5),
    timeZone: (s?.time_zone as string | null) ?? "America/New_York",
  };
  const p = prefs.data as Record<string, unknown> | null;
  return {
    user,
    pushEnabled: Boolean(p?.enabled),
    deviceCount: subscriptions.count ?? 0,
    values,
    alertTypes: Object.fromEntries(ALERT_COLUMNS.map((t) => [t, p ? Boolean(p[`${t}_enabled`]) : true])),
    cashAccounts: (accounts.data ?? []).map((a) => {
      const item = a.plaid_items as unknown as { institution_name: string };
      return {
        id: String(a.id),
        label: [item.institution_name, a.display_name ?? a.name, a.mask].filter(Boolean).join(" "),
        on: Boolean(a.is_spending_cash),
      };
    }),
  };
}

export default async function SettingsPage() {
  const loaded = await loadSettings();
  const user = loaded?.user ?? null;

  return (
    <TabPage title="Settings" back={{ href: "/accounts", label: "Accounts", phoneOnly: true }}>
      <div className="page-columns">
        {loaded && (
          <section aria-labelledby="money-heading" className="mt-10 border-t border-rule pt-7">
            <h2 id="money-heading" className="text-section font-semibold">
              Safe to spend and alerts
            </h2>
            {loaded.cashAccounts.length > 0 && <SpendingCashToggles accounts={loaded.cashAccounts} />}
            <SettingsForm values={loaded.values} timeZones={Intl.supportedValuesOf("timeZone")} />
          </section>
        )}

        <div className="page-side">
          <section aria-labelledby="notifications-heading" className="mt-10 border-t border-rule pt-7">
            <h2 id="notifications-heading" className="text-section font-semibold">
              Notifications
            </h2>
            <PushSettings initialEnabled={loaded?.pushEnabled ?? false} initialDeviceCount={loaded?.deviceCount ?? 0} />
            {loaded && (
              <>
                <AlertTypeToggles initial={loaded.alertTypes} />
                {!alertPushesEnabled() && (
                  <p className="mt-3 max-w-prose text-secondary text-ink-soft">
                    For now alerts appear on Home only. Pushing them starts once the bank data has been checked (Gate B). Reconnect alerts already push.
                  </p>
                )}
              </>
            )}
          </section>

          {loaded && (
            <section aria-labelledby="export-heading" className="mt-10 border-t border-rule pt-7">
              <h2 id="export-heading" className="text-section font-semibold">
                Your data
              </h2>
              <p className="mt-2 max-w-prose text-secondary text-ink-soft">
                A copy of everything Vault keeps about your money. Bank sign-in tokens are never included.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <a href="/api/export?format=json" download className={EXPORT_LINK}>
                  Download everything (JSON)
                </a>
                <a href="/api/export?format=csv" download className={EXPORT_LINK}>
                  Download transactions (CSV)
                </a>
              </div>
            </section>
          )}

          <section aria-labelledby="account-heading" className="mt-10 border-t border-rule pt-7">
            <h2 id="account-heading" className="text-section font-semibold">
              Account
            </h2>
            {user?.email && <p className="mt-2 text-secondary text-ink-soft">Signed in as {user.email}</p>}
            <SignOutButton />
          </section>
        </div>
      </div>
    </TabPage>
  );
}
