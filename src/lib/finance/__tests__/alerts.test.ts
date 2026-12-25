import { describe, expect, it } from "vitest";
import { makeLiability, makeStream, makeTx } from "@/test/factories";
import { collegeStudent, IDS } from "@/test/scenario";
import { findAlerts } from "../alerts";

const s = collegeStudent();
const byType = (alerts: ReturnType<typeof findAlerts>, type: string) => alerts.filter((a) => a.type === type);

describe("alert triggers on the scenario", () => {
  const alerts = findAlerts(s, s.now);

  it("fires statement due for the unpaid Amex statement due in 3 days", () => {
    expect(byType(alerts, "statement_due")).toEqual([
      expect.objectContaining({
        dedupeKey: `${IDS.amex}:2026-12-21`,
        title: "Gold 1004: $486.20 due Monday",
        url: `/accounts?account=${IDS.amex}`,
      }),
    ]);
  });

  it("fires large charge for the flight, keyed by transaction", () => {
    expect(byType(alerts, "large_charge")).toEqual([
      expect.objectContaining({ dedupeKey: "flight", title: "$310.00 at Skyward Air", url: "/activity?tx=flight" }),
    ]);
  });

  it("fires possible duplicate for the bookstore charged twice a day apart, not DoorDash two days apart", () => {
    expect(byType(alerts, "possible_duplicate")).toEqual([
      expect.objectContaining({
        dedupeKey: "books-1:books-2",
        title: "Campus Bookstore charged $45.99 twice",
        // Activity on that merchant over the two days, so both charges sit side by side.
        payload: expect.objectContaining({ merchantKey: "campus bookstore", from: "2026-12-16", to: "2026-12-17" }),
        url: "/activity?range=custom&from=2026-12-16&to=2026-12-17&merchant=campus+bookstore",
      }),
    ]);
  });

  it("doesn't alert on old history: Spotify's increase was 20 days ago", () => {
    expect(byType(alerts, "price_increase")).toEqual([]);
    expect(byType(alerts, "high_utilization")).toEqual([]);
  });
});

describe("each trigger's edges", () => {
  const now = s.now;

  it("statement due: not when paid, not 4 days out, always when overdue", () => {
    const base = { ...s, txs: [], streams: [] };
    const paid = makeLiability({ accountId: IDS.amex, lastStatementBalanceCents: 10_000, lastStatementIssueDate: "2026-11-25", nextPaymentDueDate: "2026-12-20", lastPaymentDate: "2026-12-01" });
    const far = makeLiability({ accountId: IDS.amex, lastStatementBalanceCents: 10_000, lastStatementIssueDate: "2026-11-25", nextPaymentDueDate: "2026-12-22" });
    const overdue = makeLiability({ accountId: IDS.amex, lastStatementBalanceCents: 10_000, nextPaymentDueDate: "2026-12-10", isOverdue: true });
    const zero = makeLiability({ accountId: IDS.amex, lastStatementBalanceCents: 0, nextPaymentDueDate: "2026-12-19" });
    expect(findAlerts({ ...base, liabilities: [paid, far, zero] }, now)).toEqual([]);
    expect(findAlerts({ ...base, liabilities: [overdue] }, now)).toEqual([
      expect.objectContaining({ type: "statement_due", title: "Gold 1004 is overdue" }),
    ]);
  });

  it("high utilization: over the threshold within 5 days of the estimated close, keyed by statement month", () => {
    const accounts = s.accounts.map((a) => (a.id === IDS.freedom ? { ...a, currentCents: 126_000 } : a));
    const closing = makeLiability({ accountId: IDS.freedom, lastStatementIssueDate: "2026-11-21", lastPaymentDate: "2026-12-01" });
    const alerts = findAlerts({ ...s, accounts, txs: [], streams: [], liabilities: [closing] }, now);
    expect(alerts).toEqual([
      expect.objectContaining({ type: "high_utilization", dedupeKey: `${IDS.freedom}:2026-12`, title: "Freedom 7761 is at 42% with the statement closing Monday" }),
    ]);
  });

  it("price increase: a recent charge more than 3% above the previous one, keyed by stream and date", () => {
    const old = makeTx({ id: "p1", accountId: IDS.amex, date: "2026-11-15", amountCents: 1_000 });
    const recent = makeTx({ id: "p2", accountId: IDS.amex, date: "2026-12-15", amountCents: 1_200 });
    const stream = makeStream({ id: "st", accountId: IDS.amex, merchantName: "Hulu", transactionIds: ["p1", "p2"] });
    const alerts = findAlerts({ ...s, txs: [old, recent], streams: [stream], liabilities: [] }, now);
    expect(alerts).toEqual([
      expect.objectContaining({ type: "price_increase", dedupeKey: "st:2026-12-15", title: "Hulu went up to $12.00", body: "From $10.00, charged Dec 15 to Gold 1004." }),
    ]);
  });

  it("large charge: over 3× the category median with enough history, only for recent posted or pending charges", () => {
    const history = Array.from({ length: 6 }, (_, i) =>
      makeTx({ id: `g${i}`, accountId: IDS.freedom, date: `2026-11-${10 + i}`, amountCents: 5_000, category: "GROCERIES" })
    );
    const big = makeTx({ id: "big", accountId: IDS.freedom, date: "2026-12-17", amountCents: 16_000, category: "GROCERIES", createdAt: "2026-12-17T20:00:00Z" });
    const oldArrival = makeTx({ id: "late", accountId: IDS.freedom, date: "2026-12-17", amountCents: 90_000, category: "TRAVEL", createdAt: "2026-12-10T00:00:00Z" });
    const alerts = findAlerts({ ...s, txs: [...history, big, oldArrival], streams: [], liabilities: [] }, now);
    expect(alerts.map((a) => a.dedupeKey)).toEqual(["big"]);
  });

  it("large charge keys a posted charge by the pending id it replaced, so it never fires twice", () => {
    const posted = makeTx({ id: "posted-1", pendingTransactionId: "pending-1", accountId: IDS.amex, date: "2026-12-17", amountCents: 40_000, createdAt: "2026-12-18T10:00:00Z" });
    expect(findAlerts({ ...s, txs: [posted], streams: [], liabilities: [] }, now)[0].dedupeKey).toBe("pending-1");
  });

  it("never alerts on transfers, card payments or refunds", () => {
    const transfer = makeTx({ accountId: IDS.checking, date: "2026-12-17", amountCents: 90_000, category: "TRANSFER_OUT", createdAt: "2026-12-17T20:00:00Z" });
    const refund = makeTx({ accountId: IDS.amex, date: "2026-12-17", amountCents: -90_000, createdAt: "2026-12-17T20:00:00Z" });
    expect(findAlerts({ ...s, txs: [transfer, refund], streams: [], liabilities: [] }, now)).toEqual([]);
  });
});

describe("possible duplicates that posted later than they were made", () => {
  it("links to the days Activity lists them under", () => {
    const twin = (id: string, date: string, authorizedDate: string) =>
      makeTx({ id, accountId: IDS.amex, date, authorizedDate, amountCents: 4_200, merchantKey: "cafe", createdAt: "2026-12-18T10:00:00Z" });
    const alerts = findAlerts({ ...s, txs: [twin("a", "2026-12-16", "2026-12-15"), twin("b", "2026-12-17", "2026-12-14")], streams: [], liabilities: [] }, s.now);
    expect(alerts.find((a) => a.type === "possible_duplicate")?.payload).toMatchObject({ from: "2026-12-14", to: "2026-12-15" });
  });
});

describe("dayPhrase", () => {
  it("says today, tomorrow, a weekday within the week, else the date", async () => {
    const { dayPhrase } = await import("../alerts");
    expect(["2026-12-18", "2026-12-19", "2026-12-21", "2026-12-25", "2026-12-16"].map((d) => dayPhrase(d, "2026-12-18"))).toEqual([
      "today",
      "tomorrow",
      "Monday",
      "Dec 25",
      "Dec 16",
    ]);
  });
});

describe("alert edges", () => {
  const now = s.now;

  it("skips liabilities for accounts vault doesn't have", () => {
    const orphan = makeLiability({ accountId: "nowhere", lastStatementBalanceCents: 5_000, nextPaymentDueDate: "2026-12-19", isOverdue: true });
    expect(findAlerts({ ...s, txs: [], streams: [], liabilities: [orphan] }, now)).toEqual([]);
  });

  it("never treats an inflow stream rising as a price increase", () => {
    const a = makeTx({ id: "i1", date: "2026-11-15", amountCents: 1_000 });
    const b = makeTx({ id: "i2", date: "2026-12-15", amountCents: 2_000 });
    const inflow = makeStream({ direction: "inflow", transactionIds: ["i1", "i2"] });
    expect(findAlerts({ ...s, txs: [a, b], streams: [inflow], liabilities: [] }, now).filter((x) => x.type === "price_increase")).toEqual([]);
  });

  it("names the account as 'an account' when a stream has none, and notes a pending large charge", () => {
    const a = makeTx({ id: "n1", date: "2026-11-15", amountCents: 1_000 });
    const b = makeTx({ id: "n2", date: "2026-12-15", amountCents: 1_500 });
    const stream = makeStream({ id: "na", accountId: null, merchantName: "Gym", transactionIds: ["n1", "n2"] });
    const pending = makeTx({ id: "big-pending", accountId: IDS.amex, date: "2026-12-18", pending: true, amountCents: 30_000, merchantName: null, name: null, createdAt: "2026-12-18T15:00:00Z" });
    const alerts = findAlerts({ ...s, txs: [a, b, pending], streams: [stream], liabilities: [] }, now);
    expect(alerts.find((x) => x.type === "price_increase")?.body).toBe("From $10.00, charged Dec 15 to an account.");
    expect(alerts.find((x) => x.type === "large_charge")).toMatchObject({
      title: "$300.00 at an unknown merchant",
      body: "On Gold 1004, today, still pending.",
    });
  });
});
