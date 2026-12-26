import { addDateKeyDays, monthStartDateKey } from "@/lib/time-zone";
import { FILTER_CATEGORIES } from "./categories";

// Activity's filters live in the URL (?q=…&account=…&cat=…), so Back works and Home can deep-link
// into a filtered view. Parsing is strict: anything malformed is dropped, never trusted.

export type Range = "all" | "this-month" | "last-month" | "90d" | "custom";

export type ActivityFilter = {
  q: string;
  accounts: string[];
  categories: string[];
  range: Range;
  from: string | null;
  to: string | null;
  pending: boolean;
  note: boolean;
  ai: boolean;
  /** Charges still waiting on a refund. */
  refund: boolean;
  transfers: "shown" | "hidden";
  merchant: string | null;
};

type Params = Record<string, string | string[] | undefined>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const RANGES: Range[] = ["all", "this-month", "last-month", "90d", "custom"];

const one = (p: Params, key: string) => {
  const v = p[key];
  return (Array.isArray(v) ? v[0] : v) ?? "";
};
const list = (p: Params, key: string) =>
  one(p, key)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
const date = (s: string) => (DATE.test(s) && !Number.isNaN(Date.parse(s)) ? s : null);

export function parseActivityParams(p: Params): ActivityFilter {
  const flags = new Set(list(p, "flags"));
  const range = one(p, "range") as Range;
  const merchant = one(p, "merchant").trim().slice(0, 100);
  return {
    q: one(p, "q").trim().slice(0, 80),
    accounts: list(p, "account").filter((id) => UUID.test(id)),
    categories: list(p, "cat").filter((c) => FILTER_CATEGORIES.includes(c)),
    range: RANGES.includes(range) ? range : "all",
    from: date(one(p, "from")),
    to: date(one(p, "to")),
    pending: flags.has("pending"),
    note: flags.has("note"),
    ai: flags.has("ai"),
    refund: flags.has("refund"),
    transfers: one(p, "transfers") === "hidden" ? "hidden" : "shown",
    merchant: merchant === "" ? null : merchant,
  };
}

/** Plaid transaction ids and database uuids: letters, digits, `-` and `_`. */
const TX_KEY = /^[A-Za-z0-9_-]{1,128}$/;

/** `?tx=`: the transaction an alert points at. Not a filter; Activity opens its sheet over the list. */
export function parseFocusParam(p: Params): string | null {
  const tx = one(p, "tx");
  return TX_KEY.test(tx) ? tx : null;
}

export function isFiltered(f: ActivityFilter): boolean {
  return (
    f.q !== "" ||
    f.accounts.length > 0 ||
    f.categories.length > 0 ||
    f.range !== "all" ||
    f.pending ||
    f.note ||
    f.ai ||
    f.refund ||
    f.transfers === "hidden" ||
    f.merchant !== null
  );
}

export function dateBounds(f: ActivityFilter, today: string): { from: string | null; to: string | null } | null {
  switch (f.range) {
    case "this-month":
      return { from: monthStartDateKey(today), to: today };
    case "last-month": {
      const thisMonth = monthStartDateKey(today);
      return { from: monthStartDateKey(addDateKeyDays(thisMonth, -1)), to: addDateKeyDays(thisMonth, -1) };
    }
    case "90d":
      return { from: addDateKeyDays(today, -89), to: today };
    case "custom":
      return { from: f.from, to: f.to };
    default:
      return null;
  }
}

/** The /activity URL for these filters, with `patch` applied; stable order so links compare equal. */
export function filterHref(f: ActivityFilter, patch: Partial<ActivityFilter> = {}): string {
  const g = { ...f, ...patch };
  const params = new URLSearchParams();
  if (g.q) params.set("q", g.q);
  if (g.accounts.length) params.set("account", g.accounts.join(","));
  if (g.categories.length) params.set("cat", g.categories.join(","));
  if (g.range !== "all") params.set("range", g.range);
  if (g.range === "custom" && g.from) params.set("from", g.from);
  if (g.range === "custom" && g.to) params.set("to", g.to);
  const flags = [g.pending && "pending", g.note && "note", g.ai && "ai", g.refund && "refund"].filter(Boolean);
  if (flags.length) params.set("flags", flags.join(","));
  if (g.transfers === "hidden") params.set("transfers", "hidden");
  if (g.merchant) params.set("merchant", g.merchant);
  const qs = params.toString().replaceAll("%2C", ",");
  return qs ? `/activity?${qs}` : "/activity";
}

/** A merchant's page under Spending. */
export const merchantHref = (merchantKey: string) => `/spending/merchant?${new URLSearchParams({ m: merchantKey })}`;

const AMOUNT = /^\$?(\d{1,7}(?:\.\d{1,2})?)$/;

/** A PostgREST `or` filter for the search box. Characters PostgREST treats as syntax are removed. */
export function searchClause(q: string): string | null {
  const clean = q.replace(/[,()*%\\"]/g, "").trim();
  if (!clean) return null;
  const parts = [`merchant_name.ilike.*${clean}*`, `name.ilike.*${clean}*`, `note.ilike.*${clean}*`];
  const amount = AMOUNT.exec(clean);
  if (amount) parts.push(`amount.eq.${amount[1]}`, `amount.eq.-${amount[1]}`);
  return parts.join(",");
}
