import type { Metadata } from "next";
import { TabPage } from "@/components/layout/TabPage";
import { PushSettings } from "@/components/settings/PushSettings";
import { SignOutButton } from "@/components/settings/SignOutButton";
import { getSession } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Settings – Vault" };
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const { supabase, user } = await getSession();

  const [prefs, subscriptions] = user
    ? await Promise.all([
        supabase.from("notification_preferences").select("enabled").eq("user_id", user.id).maybeSingle(),
        supabase.from("push_subscriptions").select("id", { count: "exact", head: true }).eq("user_id", user.id),
      ])
    : [null, null];

  return (
    <TabPage title="Settings">
      <section aria-labelledby="notifications-heading" className="mt-10 border-t border-rule pt-7">
        <h2 id="notifications-heading" className="text-section font-semibold">
          Notifications
        </h2>
        <PushSettings
          initialEnabled={prefs?.data?.enabled ?? false}
          initialDeviceCount={subscriptions?.count ?? 0}
        />
      </section>

      <section aria-labelledby="account-heading" className="mt-10 border-t border-rule pt-7">
        <h2 id="account-heading" className="text-section font-semibold">
          Account
        </h2>
        {user?.email && <p className="mt-2 text-secondary text-ink-soft">Signed in as {user.email}</p>}
        <SignOutButton />
      </section>
    </TabPage>
  );
}
