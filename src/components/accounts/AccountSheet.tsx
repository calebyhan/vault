"use client";

import Link from "next/link";
import { useActionState, useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { setDisplayName, setHidden } from "@/app/(tabs)/accounts/actions";
import { setSpendingCash } from "@/app/(tabs)/settings/actions";
import { Amount } from "@/components/money/Amount";
import { Switch } from "@/components/settings/MoneySettings";
import { formatCents } from "@/lib/finance/money";
import { shortDate } from "@/lib/format/date-key";
import type { AccountDetails } from "@/lib/queries/accounts";
import { chartPath, quantityLabel, type BalanceHistory, type HoldingsView } from "@/lib/views/account-sheet";

const BUTTON = "inline-flex min-h-11 items-center justify-center rounded-[10px] border border-button-edge bg-raised px-4 text-secondary font-medium";
const TYPE_LABELS: Record<string, string> = { depository: "Bank account", credit: "Credit card", loan: "Loan", investment: "Investment account" };

type Props = {
  accountId: string;
  label: string;
  mask: string | null;
  spendingCash: boolean;
  hidden: boolean;
  details: AccountDetails;
};

const sheetId = (accountId: string) => `account-sheet-${accountId}`;

/** An account row as a button that opens its sheet. The sheet lives elsewhere (see AccountSheet). */
export function AccountRowButton({ accountId, children }: { accountId: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={() => (document.getElementById(sheetId(accountId)) as HTMLDialogElement | null)?.showModal()}
      className="block w-full py-3 text-left"
    >
      {children}
    </button>
  );
}

/** Opens an account's sheet when an alert links to it (`/accounts?account=…`), then drops the param so Back and reload don't reopen it. */
export function OpenSheetOnArrival({ accountId }: { accountId: string }) {
  useEffect(() => {
    const dialog = document.getElementById(sheetId(accountId)) as HTMLDialogElement | null;
    if (dialog && !dialog.open) dialog.showModal();
    // Not a navigation: the page stays put; Next keeps its router in step with history.replaceState.
    window.history.replaceState(null, "", "/accounts");
  }, [accountId]);
  return null;
}

/**
 * The account sheet (plan: Account sheet): name, details, switches, See transactions, history, holdings.
 * Every sheet is rendered in one list keyed by account, apart from the rows: hiding an account moves
 * its row into "hidden accounts", and the open sheet (with its "Saved.") must not unmount with it.
 */
export function AccountSheet({ accountId, label, mask, spendingCash, hidden, details }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  /** Runs one edit; `undo` puts an optimistic switch back if it didn't save. */
  const save = (what: () => Promise<{ ok: boolean }>, undo: () => void, done = "Saved.") =>
    startTransition(async () => {
      setMessage("");
      const result = await what();
      if (!result.ok) undo();
      setMessage(result.ok ? done : "Didn’t save. Try again.");
    });

  // A form action of its own (not a transition started inside one): its result is the message.
  const [renamed, rename, renaming] = useActionState(async (_prev: string, formData: FormData) => {
    const result = await setDisplayName(accountId, String(formData.get("name") ?? ""));
    return result.ok ? "Renamed." : "Didn’t save. Try again.";
  }, "");

  return (
    <>
      <dialog
        id={sheetId(accountId)}
        ref={dialogRef}
        aria-labelledby={titleId}
        className="sheet m-0 mt-auto max-h-[85dvh] w-full max-w-none overflow-y-auto rounded-t-2xl border border-rule bg-raised p-6 text-ink backdrop:bg-ink/30 sm:m-auto sm:max-w-md sm:rounded-2xl"
      >
        <h2 id={titleId} className="text-section font-semibold">
          {label}
        </h2>

        <RenameForm action={rename} displayName={details.displayName} plaidName={details.plaidName} disabled={pending || renaming} />

        <AccountFacts details={details} mask={mask} />

        <AccountSwitches accountId={accountId} cashAccount={details.type === "depository"} spendingCash={spendingCash} hidden={hidden} pending={pending} save={save} />
        <p role="status" className="mt-1 min-h-5 text-secondary text-ink-soft">
          {message || renamed}
        </p>

        <Link href={`/activity?account=${accountId}`} className="mt-2 inline-flex min-h-11 items-center text-body font-medium text-intaglio underline decoration-1 underline-offset-4">
          See transactions
        </Link>

        {details.history && <History history={details.history} owed={details.type === "credit" || details.type === "loan"} />}
        {details.holdings && details.holdings.count > 0 && <Holdings holdings={details.holdings} />}

        <button type="button" onClick={() => dialogRef.current?.close()} className={`${BUTTON} mt-5`}>
          Close
        </button>
      </dialog>
    </>
  );
}

function RenameForm({ action, displayName, plaidName, disabled }: { action: (formData: FormData) => void; displayName: string | null; plaidName: string | null; disabled: boolean }) {
  const nameId = useId();
  return (
    <form action={action} className="mt-4 flex items-end gap-3">
      <div className="min-w-0 flex-1">
        <label htmlFor={nameId} className="text-secondary text-ink-soft">
          Name
        </label>
        <input
          id={nameId}
          name="name"
          defaultValue={displayName ?? ""}
          placeholder={plaidName ?? "Account"}
          maxLength={60}
          className="mt-1 block min-h-11 w-full rounded-[10px] border border-button-edge bg-ground px-3 text-body"
        />
      </div>
      <button type="submit" disabled={disabled} className={BUTTON}>
        Save
      </button>
    </form>
  );
}

/** The bank's name, the last 4, the type and the balances. */
function AccountFacts({ details, mask }: { details: AccountDetails; mask: string | null }) {
  const showAvailable = details.type === "depository" && details.availableCents !== null && details.availableCents !== details.currentCents;
  return (
    <dl className="mt-4 text-body">
      {details.officialName && <Detail term="Bank’s name" value={details.officialName} />}
      {mask && <Detail term="Ends in" value={mask} />}
      <Detail term="Type" value={details.subtype ? capitalize(details.subtype) : (TYPE_LABELS[details.type] ?? "Account")} />
      {details.currentCents !== null && <Detail term="Current balance" value={<Amount cents={details.currentCents} />} />}
      {showAvailable && <Detail term="Available" value={<Amount cents={details.availableCents!} />} />}
    </dl>
  );
}

type Save = (what: () => Promise<{ ok: boolean }>, undo: () => void) => void;

/** The sheet's two switches. Each shows the server's value, or the one just chosen while it saves. */
function AccountSwitches(props: { accountId: string; cashAccount: boolean; spendingCash: boolean; hidden: boolean; pending: boolean; save: Save }) {
  const { accountId, cashAccount, pending, save } = props;
  const [chosenCash, setChosenCash] = useState<boolean | null>(null);
  const [chosenHidden, setChosenHidden] = useState<boolean | null>(null);
  return (
    <fieldset className="mt-4">
      <legend className="sr-only">Account settings</legend>
      {cashAccount && (
        <Switch
          label="Counts toward safe to spend"
          checked={chosenCash ?? props.spendingCash}
          disabled={pending}
          onChange={(value) => {
            setChosenCash(value);
            save(() => setSpendingCash(accountId, value), () => setChosenCash(!value));
          }}
        />
      )}
      <Switch
        label="Hide this account"
        checked={chosenHidden ?? props.hidden}
        disabled={pending}
        onChange={(value) => {
          setChosenHidden(value);
          save(() => setHidden(accountId, value), () => setChosenHidden(!value));
        }}
      />
    </fieldset>
  );
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function Detail({ term, value }: { term: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-rule-soft py-2 last:border-b-0">
      <dt className="text-ink-soft">{term}</dt>
      <dd className="text-condensed min-w-0 truncate text-right">{value}</dd>
    </div>
  );
}

/** A month or more of daily balances: one line, labeled with its range. No axes, no gridlines. */
function History({ history, owed }: { history: BalanceHistory; owed: boolean }) {
  const money = (cents: number) => formatCents(cents, { dollars: true, whole: true });
  return (
    <section aria-label="Balance history" className="mt-6">
      <h3 className="text-secondary text-ink-soft">{owed ? "Owed" : "Balance"}, {shortDate(history.from)} to {shortDate(history.to)}</h3>
      <svg viewBox="0 0 300 80" preserveAspectRatio="none" className="mt-2 h-20 w-full text-intaglio" aria-hidden="true">
        <path d={chartPath(history.points, 300, 80)} fill="none" stroke="currentColor" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      </svg>
      <p className="mt-1 text-secondary text-ink-soft">
        Low {money(history.lowCents)}, high {money(history.highCents)}
      </p>
    </section>
  );
}

/** The minimal Fidelity view (plan: Investments): sorted by value, gain against cost basis when Plaid has it. */
function Holdings({ holdings }: { holdings: HoldingsView }) {
  return (
    <section aria-label="Holdings" className="mt-6">
      <h3 className="text-secondary text-ink-soft">
        {holdings.count} holding{holdings.count === 1 ? "" : "s"}
        {holdings.pricesAsOf ? `, prices as of ${shortDate(holdings.pricesAsOf)} close` : ""}
      </h3>
      <ul>
        {holdings.rows.map((h) => (
          <li key={`${h.ticker ?? ""}-${h.name}`} className="flex items-baseline justify-between gap-3 border-b border-rule-soft py-2 last:border-b-0">
            <span className="text-condensed min-w-0 text-body">
              {h.name}
              <span className="block text-secondary text-ink-soft">
                {[h.ticker, h.quantity !== null ? `${quantityLabel(h.quantity)} shares` : null].filter(Boolean).join(", ")}
              </span>
            </span>
            <span className="text-right text-body">
              <Amount cents={h.valueCents} />
              {h.gainCents !== null && (
                <span className="block text-secondary text-ink-soft">
                  {h.gainCents >= 0 ? "Up " : "Down "}
                  {formatCents(Math.abs(h.gainCents), { dollars: true })}
                  {h.gainPct !== null ? ` (${Math.abs(h.gainPct)}%)` : ""}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
