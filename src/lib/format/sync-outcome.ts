// What "Sync now" says when it's done (Home's status line and Accounts). Pure and tested, so a bank
// that failed is named instead of the whole sync reading "Synced just now".

export type SyncItemResult = {
  institution: string;
  outcome: "synced" | "deferred" | "stale" | "timeout" | "needs_repair" | "error";
  added: number;
  /** Plaid was asked to check the bank now; what it finds arrives later by webhook. */
  refreshed: boolean;
};

export type SyncMessage = { text: string; error: boolean };

/** "Chase", "Chase and Amex", or "3 connections". */
function names(list: string[]): string {
  if (list.length <= 2) return list.join(" and ");
  return `${list.length} connections`;
}

export function syncOutcomeMessage(results: SyncItemResult[]): SyncMessage {
  if (results.length === 0) return { text: "No banks linked yet.", error: false };

  const broken = results.filter((r) => r.outcome === "needs_repair").map((r) => r.institution);
  if (broken.length > 0) return { text: `${names(broken)} need${broken.length === 1 ? "s" : ""} reconnecting.`, error: true };

  const failed = results.filter((r) => r.outcome === "error" || r.outcome === "timeout").map((r) => r.institution);
  if (failed.length > 0) {
    const one = failed.length === 1;
    return { text: `${names(failed)} didn’t sync. ${one ? "It’ll" : "They’ll"} try again on ${one ? "its" : "their"} own.`, error: true };
  }

  const added = results.reduce((sum, r) => sum + r.added, 0);
  if (added > 0) return { text: `Synced. ${added} new transaction${added === 1 ? "" : "s"}.`, error: false };
  if (results.some((r) => r.refreshed)) return { text: "Synced. Asked your banks for anything newer.", error: false };
  return { text: "Synced just now.", error: false };
}
