import type { Metadata } from "next";
import Link from "next/link";
import { ReconnectButton } from "@/components/accounts/AccountActions";
import { AttentionList } from "@/components/home/AttentionList";
import { RecapCard } from "@/components/home/RecapCard";
import { SafeToSpendHero } from "@/components/home/SafeToSpendHero";
import { SyncStatus } from "@/components/home/SyncStatus";
import { Amount } from "@/components/money/Amount";
import { weekdayDate } from "@/lib/format/date-key";
import { getHomeView } from "@/lib/queries/home";
import { getRecapCard } from "@/lib/queries/recap";
import { getSession } from "@/lib/supabase/server";
import type { HomeView, Status } from "@/lib/views/home";
import type { RecapCard as RecapCardView } from "@/lib/views/recap";

export const metadata: Metadata = { title: "Home – Vault" };
export const dynamic = "force-dynamic";
// Regenerate calls the model from a server action on this page.
export const maxDuration = 60;

async function loadView(): Promise<{ view: HomeView; recap: RecapCardView | null; now: Date }> {
  const now = new Date();
  const { supabase, user } = await getSession();
  if (!user) return { view: { kind: "first-run" }, recap: null, now };
  const [view, recap] = await Promise.all([getHomeView(supabase, user.id, now), getRecapCard(supabase, user.id, now)]);
  return { view, recap, now };
}

function StatusLine({ status }: { status: Status }) {
  if (status.banners.length === 0) return <SyncStatus text={status.text} />;
  return (
    <section aria-label="Connection health" className="flex flex-col gap-3">
      {status.banners.map((banner) => (
        <div key={banner.itemId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rule bg-raised px-4 py-3">
          <p className={`text-body ${banner.action === "repair" ? "text-alert" : ""}`}>{banner.text}</p>
          {banner.action && <ReconnectButton itemId={banner.itemId} institution={banner.institution} addAccounts={banner.action === "add"} renew={banner.action === "renew"} />}
        </div>
      ))}
      <SyncStatus text={status.text} />
    </section>
  );
}

function FirstRun() {
  return (
    <div className="page-shell">
      <p className="text-secondary text-ink-soft">Nothing synced yet</p>
      <h1 className="text-wide mt-7 text-[2.5rem] font-[820] leading-[1.05] tracking-[-0.02em]">Link your first bank</h1>
      <p className="mt-3 max-w-prose text-body text-ink-soft">
        Once a bank is linked, this is where you’ll see how much is safe to spend and how long it lasts.
      </p>
      <Link
        href="/accounts"
        className="mt-6 inline-flex min-h-11 items-center text-body font-medium text-intaglio underline decoration-1 underline-offset-4"
      >
        Go to Accounts
      </Link>
    </div>
  );
}

type Ready = Extract<HomeView, { kind: "ready" }>;

function ComingUp({ rows }: { rows: Ready["comingUp"] }) {
  return (
    <section aria-labelledby="coming-up-title" className="mt-10 border-t border-rule pt-6">
      <h2 id="coming-up-title" className="text-section font-semibold">
        Coming up
      </h2>
      {rows.length === 0 ? (
        <p className="mt-2 text-body text-ink-soft">Nothing due in the next 30 days.</p>
      ) : (
        <ul className="mt-2">
          {rows.map((c) => (
            <li
              key={`${c.date}-${c.label}`}
              className="grid grid-cols-[6.5rem_1fr_auto] items-baseline gap-3 border-b border-rule-soft py-3 last:border-b-0"
            >
              <span className="text-secondary text-ink-soft">{weekdayDate(c.date)}</span>
              <span className="text-condensed min-w-0 truncate text-body">
                {c.label}
                {c.kind === "card" && <span className="block text-secondary text-ink-soft">Statement balance</span>}
              </span>
              <span className="text-body">
                <Amount cents={c.amountCents} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Pace({ pace }: { pace: Ready["pace"] }) {
  return (
    <section aria-labelledby="pace-title" className="mt-10 border-t border-rule pt-6">
      <h2 id="pace-title" className="text-section font-semibold">
        This week’s pace
      </h2>
      <p className="mt-2 text-body">{pace.text}</p>
      {pace.ratio !== null && (
        <div aria-hidden="true" className="mt-3 h-1 w-full overflow-hidden rounded-full bg-tick-empty">
          <div className="h-full rounded-full bg-intaglio" style={{ width: `${Math.min(1, pace.ratio) * 100}%` }} />
        </div>
      )}
      <Link href="/spending" className="mt-2 inline-flex min-h-11 items-center text-body font-medium text-intaglio underline decoration-1 underline-offset-4">
        See this month
      </Link>
    </section>
  );
}

export default async function HomePage() {
  const { view, recap, now } = await loadView();
  if (view.kind === "first-run") return <FirstRun />;

  return (
    // The offline banner reads this: a cached copy of Home says how old its numbers are.
    <div className="page-shell" data-rendered-at={now.toISOString()}>
      <h1 className="sr-only">Home</h1>
      <StatusLine status={view.status} />

      {view.kind === "learning" ? (
        <>
          <section aria-label="Safe to spend" className="mt-8">
            <p className="text-wide text-[2rem] font-[760] leading-tight">Learning your bills</p>
            <p className="mt-2 max-w-prose text-body text-ink-soft">Safe to spend will be ready after the first full sync.</p>
          </section>
          <AttentionList items={view.attention} />
          {recap && <RecapCard card={recap} />}
        </>
      ) : (
        <>
          <SafeToSpendHero hero={view.hero} strip={view.strip} breakdown={view.breakdown} syncedAt={view.status.syncedAt} />
          <div className="page-columns">
            <div>
              <AttentionList items={view.attention} />
              <ComingUp rows={view.comingUp} />
            </div>
            <div className="page-side">
              <Pace pace={view.pace} />
              {recap && <RecapCard card={recap} />}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
