import type { SupabaseClient } from "@supabase/supabase-js";
import { dateBounds, isFiltered, searchClause, type ActivityFilter } from "@/lib/activity/params";
import { spendingGroupsOf, TRANSFER_CATEGORIES } from "@/lib/activity/categories";
import { groupDays, type ActivityDay } from "@/lib/activity/view";
import { makeClassifier, type TxKind } from "@/lib/finance/classify";
import { formatCents } from "@/lib/finance/money";
import type { AccountType, FinAccount, FinTx } from "@/lib/finance/types";
import { shortInstitution } from "@/lib/format/institution";
import { addDateKeyDays, monthStartDateKey, safeTimeZone, zonedDateKey } from "@/lib/time-zone";
import { fetchAll, toTx, TX_COLUMNS, type Row } from "./finance";

// Activity (plan: Activity): every transaction, filtered by the URL, 50 rows a page. A page always
// holds whole days, so each day's spending total is complete; the cursor is the last day shown.
// A day is the day a charge was made (v_transactions.spent_on), as everywhere spending is totaled.

const PAGE_ROWS = 50;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export type ActivityAccount = { id: string; label: string };
export type ActivityPage = {
  days: ActivityDay[];
  nextCursor: string | null;
  summary: { text: string } | null;
  accounts: ActivityAccount[];
};

function must<T>(what: string, result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(`activity: ${what} failed: ${result.error.message}`);
  return result.data as T;
}

/** Every account of a live connection, hidden ones included: hiding is about lists, not spending. */
export async function loadAccounts(db: SupabaseClient, userId: string): Promise<FinAccount[]> {
  const rows = must(
    "accounts",
    await db
      .from("accounts")
      .select("id, item_id, name, display_name, mask, type, subtype, hidden, is_spending_cash, plaid_items!inner(institution_name, status)")
      .eq("user_id", userId)
      .neq("plaid_items.status", "revoked")
  ) as Row[];
  return rows.map((r) => {
    const item = r.plaid_items as { institution_name: string };
    return {
      id: String(r.id),
      itemId: String(r.item_id),
      institution: item.institution_name,
      name: String(r.display_name ?? r.name ?? "Account"),
      mask: (r.mask as string | null) ?? null,
      type: (["depository", "credit", "loan", "investment"].includes(String(r.type)) ? r.type : "other") as AccountType,
      subtype: (r.subtype as string | null) ?? null,
      currentCents: null,
      availableCents: null,
      limitCents: null,
      hidden: Boolean(r.hidden),
      isSpendingCash: Boolean(r.is_spending_cash),
    };
  });
}

/** Transfer-like rows around a date range, so own-transfer matching sees both halves. */
async function transferContext(db: SupabaseClient, userId: string, accountIds: string[], from: string, to: string): Promise<FinTx[]> {
  const rows = await fetchAll("transfer context", (a, b) =>
    db
      .from("v_transactions")
      .select(TX_COLUMNS)
      .eq("user_id", userId)
      .in("account_id", accountIds)
      .in("effective_category", [...TRANSFER_CATEGORIES])
      .gte("date", addDateKeyDays(from, -3))
      .lte("date", addDateKeyDays(to, 3))
      .order("date")
      .order("id")
      .range(a, b)
  );
  return rows.map((r) => toTx(r, "db"));
}

export async function getActivityPage(
  db: SupabaseClient,
  userId: string,
  filter: ActivityFilter,
  cursor: string | null,
  now: Date
): Promise<ActivityPage> {
  const settings = must("settings", await db.from("settings").select("time_zone").eq("user_id", userId).maybeSingle()) as Row | null;
  const today = zonedDateKey(now, safeTimeZone((settings?.time_zone as string | null) ?? null, "America/New_York"));
  const accounts = await loadAccounts(db, userId);
  const live = accounts.map((a) => a.id);
  const liveSet = new Set(live);
  const accountIds = filter.accounts.length ? filter.accounts.filter((id) => liveSet.has(id)) : live;
  const labels = new Map(accounts.map((a) => [a.id, [shortInstitution(a.institution), a.name, a.mask].filter(Boolean).join(" ")]));
  const accountList = accounts.map((a) => ({ id: a.id, label: labels.get(a.id)! }));
  if (accountIds.length === 0) return { days: [], nextCursor: null, summary: null, accounts: accountList };

  const bounds = dateBounds(filter, today);
  const search = searchClause(filter.q);
  const filtered = (columns: string) => {
    let q = db.from("v_transactions").select(columns).eq("user_id", userId).in("account_id", accountIds);
    if (filter.categories.length) q = q.in("spending_group", spendingGroupsOf(filter.categories));
    if (bounds?.from) q = q.gte("spent_on", bounds.from);
    if (bounds?.to) q = q.lte("spent_on", bounds.to);
    if (filter.pending) q = q.eq("pending", true);
    if (filter.note) q = q.not("note", "is", null);
    if (filter.ai) q = q.eq("category_source", "ai");
    if (filter.merchant) q = q.eq("merchant_key", filter.merchant);
    if (search) q = q.or(search);
    return q;
  };

  let rows = must(
    "page",
    await (cursor ? filtered(TX_COLUMNS).lt("spent_on", cursor) : filtered(TX_COLUMNS)).order("spent_on", { ascending: false }).order("id", { ascending: false }).limit(PAGE_ROWS)
  ) as unknown as Row[];
  let nextCursor: string | null = null;
  if (rows.length === PAGE_ROWS) {
    // Finish the last day so its total is whole; the next page starts the day before.
    const lastDay = String(rows[rows.length - 1].spent_on);
    const wholeDay = must("last day", await filtered(TX_COLUMNS).eq("spent_on", lastDay)) as unknown as Row[];
    rows = [...rows.filter((r) => r.spent_on !== lastDay), ...wholeDay];
    nextCursor = lastDay;
  }

  const pageTxs = rows.map((r) => toTx(r, "db"));
  const classify = async (txs: FinTx[]) => {
    if (txs.length === 0) return makeClassifier([], accounts);
    const dates = txs.map((t) => t.date).sort();
    const context = await transferContext(db, userId, live, dates[0], dates[dates.length - 1]);
    const seen = new Set(txs.map((t) => t.id));
    return makeClassifier([...txs, ...context.filter((t) => !seen.has(t.id))], accounts);
  };
  const classifier = await classify(pageTxs);
  const shown = (txs: FinTx[]) =>
    filter.transfers === "hidden"
      ? txs.filter((t) => !(classifier.kind(t) === "other" && t.category !== null && TRANSFER_CATEGORIES.has(t.category)))
      : txs;

  let summary: ActivityPage["summary"] = null;
  if (cursor === null) {
    const summaryFilter = isFiltered(filter) ? filtered : (columns: string) => filtered(columns).gte("spent_on", monthStartDateKey(today)).lte("spent_on", today);
    // A runtime column list leaves the builder untyped; the rows are TX_COLUMNS, as everywhere here.
    type RowsQuery = PromiseLike<{ data: Row[] | null; error: { message: string } | null }>;
    const all = (await fetchAll("summary", (a, b) => summaryFilter(TX_COLUMNS).order("date").order("id").range(a, b) as unknown as RowsQuery)).map((r) =>
      toTx(r, "db")
    );
    const summaryClassifier = await classify(all);
    const counted = filter.transfers === "hidden"
      ? all.filter((t) => !(summaryClassifier.kind(t) === "other" && t.category !== null && TRANSFER_CATEGORIES.has(t.category)))
      : all;
    const spent = counted.filter((t) => summaryClassifier.isSpending(t)).reduce((sum, t) => sum + t.amountCents, 0);
    const money = formatCents(spent, { dollars: true });
    summary = isFiltered(filter)
      ? { text: `${money} spent, ${counted.length} matching transaction${counted.length === 1 ? "" : "s"}` }
      : { text: `${MONTHS[Number(today.slice(5, 7)) - 1]}: ${money} spent, ${counted.length} transaction${counted.length === 1 ? "" : "s"}` };
  }

  return { days: groupDays(shown(pageTxs), classifier, labels), nextCursor, summary, accounts: accountList };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The transaction an alert points at (`?tx=`), as the sheet needs it: database id and kind.
 * Alerts key a charge by its Plaid id, or by the pending id it replaced once it posts, so the key
 * matches either. Null when the charge is gone (Plaid removed it) or the key is foreign.
 * `key` goes into a PostgREST `or` filter, so it must come from parseFocusParam (no `,` `.` or `()`).
 */
export async function getFocusTransaction(
  db: SupabaseClient,
  userId: string,
  key: string
): Promise<{ id: string; kind: TxKind } | null> {
  const match = [`plaid_transaction_id.eq.${key}`, `pending_transaction_id.eq.${key}`, ...(UUID.test(key) ? [`id.eq.${key}`] : [])];
  const rows = must(
    "focus transaction",
    // Posted first: a posted row and the pending row it replaced never both survive a sync, but prefer the posted one if they do.
    await db.from("v_transactions").select(TX_COLUMNS).eq("user_id", userId).or(match.join(",")).order("pending").limit(1)
  ) as unknown as Row[];
  if (rows.length === 0) return null;
  const tx = toTx(rows[0], "db");
  const accounts = await loadAccounts(db, userId);
  if (!accounts.some((a) => a.id === tx.accountId)) return null;
  const context = await transferContext(db, userId, accounts.map((a) => a.id), tx.date, tx.date);
  const classifier = makeClassifier([tx, ...context.filter((t) => t.id !== tx.id)], accounts);
  return { id: tx.id, kind: classifier.kind(tx) };
}

/** Distinct merchant keys I've had charges from, for "Also N similar merchants". */
export async function merchantKeys(db: SupabaseClient, userId: string): Promise<string[]> {
  const rows = await fetchAll("merchant keys", (a, b) =>
    db.from("transactions").select("merchant_key").eq("user_id", userId).not("merchant_key", "is", null).order("merchant_key").range(a, b)
  );
  return [...new Set(rows.map((r) => String(r.merchant_key)))];
}
