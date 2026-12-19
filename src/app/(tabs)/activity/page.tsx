import type { Metadata } from "next";
import Link from "next/link";
import { ActivityFilters } from "@/components/activity/ActivityFilters";
import { ActivityList } from "@/components/activity/ActivityList";
import { TabPage } from "@/components/layout/TabPage";
import { filterHref, isFiltered, parseActivityParams, parseFocusParam } from "@/lib/activity/params";
import { getActivityPage, getFocusTransaction } from "@/lib/queries/activity";
import { getSession } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Activity – Vault" };
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function ActivityPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const filter = parseActivityParams(params);
  const focusKey = parseFocusParam(params);
  const { supabase, user } = await getSession();
  const [page, focus] = user
    ? await Promise.all([
        getActivityPage(supabase, user.id, filter, null, new Date()),
        focusKey ? getFocusTransaction(supabase, user.id, focusKey) : null,
      ])
    : [null, null];

  if (!page || page.accounts.length === 0) {
    return (
      <TabPage title="Activity">
        <p className="mt-2 text-body text-ink-soft">Link a bank to see transactions.</p>
        <Link href="/accounts" className="mt-4 inline-flex min-h-11 items-center text-body font-medium text-intaglio underline underline-offset-4">
          Go to Accounts
        </Link>
      </TabPage>
    );
  }

  // Load-more requests carry the same filters, as plain strings.
  const href = filterHref(filter);
  const pageParams = Object.fromEntries(new URLSearchParams(href.split("?")[1] ?? ""));

  return (
    <TabPage title="Activity">
      <ActivityFilters filter={filter} accounts={page.accounts} />
      {page.summary && <p className="mt-4 text-body">{page.summary.text}</p>}
      {focusKey && !focus && (
        <p role="status" className="mt-4 text-body text-ink-soft">
          That charge isn’t in Vault anymore. The bank may have dropped it when it posted.
        </p>
      )}
      {/* Always mounted (even with no rows), so an open sheet and its Undo survive an edit that filters its row out. */}
      <ActivityList key={href} days={page.days} cursor={page.nextCursor} params={pageParams} filtered={isFiltered(filter)} focus={focus} />
    </TabPage>
  );
}
