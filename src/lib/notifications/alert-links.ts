import { filterHref, parseActivityParams } from "@/lib/activity/params";

// Where an alert takes me (plan: M5, alerts lead somewhere). Worked out from the alert's type and
// payload, not stored, so the push and the Home inbox agree and alerts recorded before M5 get links too.

const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const txHref = (id: string | null) => (id ? `/activity?tx=${encodeURIComponent(id)}` : "/activity");

function duplicateHref(payload: Record<string, unknown>): string {
  const merchant = text(payload.merchantKey);
  const from = text(payload.from);
  const to = text(payload.to);
  if (merchant && from && to && DATE.test(from) && DATE.test(to)) {
    return filterHref(parseActivityParams({}), { merchant, range: "custom", from, to });
  }
  // Recorded before M5: the payload only has the two ids, so open the later charge.
  const ids = Array.isArray(payload.transactionIds) ? payload.transactionIds : [];
  return txHref(text(ids.at(-1)));
}

export function alertHref(type: string, payload: Record<string, unknown>): string {
  switch (type) {
    case "large_charge":
    case "refund_overdue":
      return txHref(text(payload.transactionId));
    case "possible_duplicate":
      return duplicateHref(payload);
    case "statement_due":
    case "high_utilization": {
      const account = text(payload.accountId);
      return account ? `/accounts?account=${encodeURIComponent(account)}` : "/accounts";
    }
    case "price_increase": {
      const stream = text(payload.streamId);
      return stream ? `/recurring#stream-${encodeURIComponent(stream)}` : "/recurring";
    }
    case "connection_broken":
    case "consent_expiring":
    case "snapshot_missed":
      return "/accounts";
    case "weekly_recap":
      return "/home#recap";
    default:
      return "/home";
  }
}
