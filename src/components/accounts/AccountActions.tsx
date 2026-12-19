"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { usePlaidLink } from "@/components/plaid/usePlaidLink";

const buttonClass =
  "inline-flex min-h-11 items-center justify-center rounded-[10px] border border-button-edge bg-raised px-4 text-secondary font-medium text-ink disabled:opacity-60";

async function postJson<T>(url: string, body?: unknown): Promise<{ ok: boolean; data: T & { error?: string } }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // Both bodies are read leniently: an error body may carry { error }, and a missing body reads as {}.
  if (!res.ok) return { ok: false, data: (await res.json().catch(() => ({}))) as T & { error?: string } };
  return { ok: true, data: (await res.json().catch(() => ({}))) as T & { error?: string } };
}

function Status({ text, error }: { text: string | null; error?: boolean }) {
  return (
    <p role="status" aria-live="polite" className={`min-h-[1.45em] text-secondary ${error ? "text-alert" : "text-ink-soft"}`}>
      {text}
    </p>
  );
}

/** Link an institution: the slot confirmation is the real guard against linking a bank twice. */
export function LinkInstitution({ confirm, refusal }: { confirm: string | null; refusal: string | null }) {
  const router = useRouter();
  const openLink = usePlaidLink();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);

  async function link(kind: "banking" | "investments") {
    dialogRef.current?.close();
    setBusy(true);
    setStatus(null);
    try {
      const token = await postJson<{ linkToken: string }>("/api/plaid/link-token", { mode: "new", kind });
      if (!token.ok) throw new Error(token.data.error ?? "Couldn’t start Plaid Link.");
      const outcome = await openLink(token.data.linkToken);
      if (outcome.kind === "exit") {
        setStatus(outcome.message ? { text: outcome.message, error: true } : null);
        return;
      }
      if (!outcome.institution) throw new Error("Plaid didn’t say which bank was linked. Nothing was saved.");
      setStatus({ text: `Saving ${outcome.institution.name}…` });
      const saved = await postJson("/api/plaid/exchange", { publicToken: outcome.publicToken, institution: outcome.institution, kind });
      if (!saved.ok) throw new Error(saved.data.error ?? "Linking didn’t finish.");
      setStatus({ text: `${outcome.institution.name} linked. Loading its history in the background.` });
      router.refresh();
    } catch (err) {
      setStatus({ text: err instanceof Error ? err.message : "Linking didn’t finish.", error: true });
    } finally {
      setBusy(false);
    }
  }

  if (refusal) return <p className="text-secondary text-ink-soft">{refusal}</p>;

  return (
    <>
      <button type="button" className={buttonClass} disabled={busy} onClick={() => dialogRef.current?.showModal()}>
        Link an institution
      </button>
      <Status text={status?.text ?? null} error={status?.error} />
      <dialog
        ref={dialogRef}
        aria-labelledby="link-sheet-title"
        className="sheet m-0 mt-auto w-full max-w-none rounded-t-2xl border border-rule bg-raised p-6 text-ink backdrop:bg-ink/30 sm:m-auto sm:max-w-md sm:rounded-2xl"
      >
        <h2 id="link-sheet-title" className="text-section font-semibold">
          Link an institution
        </h2>
        <p className="mt-2 text-body">{confirm}</p>
        <p className="mt-1 text-secondary text-ink-soft">
          Vault’s plan allows 10 connections for good, and removing one doesn’t give its slot back. Link each bank only once;
          use Reconnect to fix a broken one.
        </p>
        <div className="mt-5 flex flex-col gap-3">
          <button type="button" className={buttonClass} onClick={() => link("banking")}>
            A bank or credit card
          </button>
          <button type="button" className={buttonClass} onClick={() => link("investments")}>
            A brokerage or retirement account
          </button>
          <button type="button" className="min-h-11 text-secondary text-ink-soft" onClick={() => dialogRef.current?.close()}>
            Cancel
          </button>
        </div>
      </dialog>
    </>
  );
}

/** Update mode: repairs a connection (or adds new accounts) without creating an Item or using a slot. */
export function ReconnectButton({ itemId, institution, addAccounts }: { itemId: string; institution: string; addAccounts?: boolean }) {
  const router = useRouter();
  const openLink = usePlaidLink();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);

  async function reconnect() {
    setBusy(true);
    setStatus(null);
    try {
      const token = await postJson<{ linkToken: string }>("/api/plaid/link-token", {
        mode: "update",
        itemId,
        accountSelection: addAccounts === true,
      });
      if (!token.ok) throw new Error(token.data.error ?? "Couldn’t start Plaid Link.");
      const outcome = await openLink(token.data.linkToken);
      if (outcome.kind === "exit") {
        setStatus(outcome.message ? { text: outcome.message, error: true } : null);
        return;
      }
      const done = await postJson("/api/plaid/repaired", { itemId, accountsAdded: addAccounts === true });
      if (!done.ok) throw new Error(done.data.error ?? "Couldn’t update the connection.");
      setStatus({ text: `${institution} reconnected. Syncing now.` });
      router.refresh();
    } catch (err) {
      setStatus({ text: err instanceof Error ? err.message : "Reconnecting didn’t finish.", error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button type="button" className={buttonClass} disabled={busy} onClick={reconnect}>
        {addAccounts ? "Add account" : "Reconnect"}
      </button>
      <Status text={status?.text ?? null} error={status?.error} />
    </div>
  );
}

export function SyncNowButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null);

  async function syncNow() {
    setBusy(true);
    setStatus({ text: "Syncing…" });
    try {
      const res = await postJson<{ results: { outcome: string; added: number }[] }>("/api/plaid/sync");
      if (!res.ok) throw new Error(res.data.error ?? "Sync didn’t finish.");
      const broken = res.data.results.filter((r) => r.outcome === "needs_repair").length;
      const added = res.data.results.reduce((sum, r) => sum + r.added, 0);
      setStatus(
        broken > 0
          ? { text: `${broken} connection${broken === 1 ? "" : "s"} need${broken === 1 ? "s" : ""} reconnecting.`, error: true }
          : { text: added > 0 ? `Synced. ${added} new transaction${added === 1 ? "" : "s"}.` : "Synced just now." }
      );
      router.refresh();
    } catch (err) {
      setStatus({ text: err instanceof Error ? err.message : "Sync didn’t finish.", error: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className={buttonClass} disabled={busy} onClick={syncNow}>
        Sync now
      </button>
      <Status text={status?.text ?? null} error={status?.error} />
    </>
  );
}
