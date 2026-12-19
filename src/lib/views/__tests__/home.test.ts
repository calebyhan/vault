import { describe, expect, it } from "vitest";
import type { FinanceData, FinItem } from "@/lib/queries/finance";
import { collegeStudent, IDS } from "@/test/scenario";
import { buildHome } from "../home";

const s = collegeStudent();
const item = (overrides: Partial<FinItem>): FinItem => ({
  id: "item-chase",
  institution: "Chase",
  status: "ok",
  products: ["transactions", "liabilities"],
  historicalUpdateComplete: true,
  lastSyncedAt: "2026-12-18T16:48:00Z",
  errorCode: null,
  newAccountsAvailable: false,
  consentExpiresAt: null,
  ...overrides,
});
const data = (overrides: Partial<FinanceData> = {}): FinanceData => ({
  ...s,
  items: [
    item({}),
    item({ id: "item-amex", institution: "American Express", lastSyncedAt: "2026-12-18T16:50:00Z" }),
    item({ id: "item-fidelity", institution: "Fidelity", products: ["investments"] }),
  ],
  quietHours: { start: "22:00", end: "08:00", timeZone: "America/New_York" },
  ...overrides,
});

describe("buildHome on the scenario", () => {
  const home = buildHome(data(), [], s.now);
  if (home.kind !== "ready") throw new Error("expected a ready home");

  it("says when the oldest connection last synced, and carries that time (the runway strip refills when it changes)", () => {
    expect(home.status).toEqual({ text: "Synced 12 min ago", syncedAt: "2026-12-18T16:48:00Z", banners: [] });
  });

  it("warns from 14 days before a bank's access ends, with Renew", () => {
    const home = buildHome(data({ items: [item({ consentExpiresAt: "2026-12-28T15:00:00Z" })] }), [], s.now);
    expect(home).toMatchObject({
      status: { banners: [{ itemId: "item-chase", institution: "Chase", text: "Chase access ends Dec 28. Renew it to keep syncing.", action: "renew" }] },
    });
  });

  it("puts a broken connection's banner first, whatever order the banks were linked in", () => {
    const items = [item({ consentExpiresAt: "2026-12-28T15:00:00Z" }), item({ id: "t", institution: "Tartan Bank", status: "needs_repair" })];
    const home = buildHome(data({ items }), [], s.now);
    expect(home.kind !== "first-run" && home.status.banners.map((b) => b.action)).toEqual(["repair", "renew"]);
  });

  it("has no sync time until every working connection has synced", () => {
    const fresh = buildHome(data({ items: [item({}), item({ id: "new", lastSyncedAt: null })] }), [], s.now);
    expect(fresh).toMatchObject({ status: { text: "Not synced yet", syncedAt: null } });
  });

  it("leads with safe to spend in whole dollars and how long it lasts", () => {
    expect(home.hero).toMatchObject({
      headline: "$1,014",
      words: "Safe to spend. Lasts about 45 days.",
      state: "comfortable",
      mayBeOff: false,
    });
  });

  it("draws a 30-day strip from today to Jan 16, filled to the runway, with a notch per bill and card due date", () => {
    expect(home.strip).toEqual({
      ticks: 30,
      filled: 30,
      notches: [
        { day: 3, label: "Gold 1004 due" },
        { day: 10, label: "Spotify" },
        { day: 15, label: "Mint Mobile" },
        { day: 18, label: "Notion" },
      ],
      endLabel: "Jan 16",
    });
  });

  it("lists what's coming up, card due dates included, by date", () => {
    expect(home.comingUp.map((c) => [c.date, c.label, c.amountCents])).toEqual([
      ["2026-12-21", "Gold 1004 due", 48_620],
      ["2026-12-28", "Spotify", 1_299],
      ["2027-01-02", "Mint Mobile", 4_500],
      ["2027-01-05", "Notion", 1_000],
    ]);
  });

  it("breaks the number down: cash by account, cards, bills, buffer", () => {
    expect(home.breakdown).toMatchObject({
      cash: [{ label: "Chase Checking 2210", cents: 190_412 }],
      cards: [
        { label: "American Express Gold 1004", cents: 53_615 },
        { label: "Chase Freedom 7761", cents: 8_640 },
      ],
      bills: [
        { label: "Spotify", date: "2026-12-28", cents: 1_299 },
        { label: "Mint Mobile", date: "2027-01-02", cents: 4_500 },
        { label: "Notion", date: "2027-01-05", cents: 1_000 },
      ],
      bufferCents: 20_000,
      safeCents: 101_358,
    });
  });

  it("gives this week's pace in whole dollars", () => {
    expect(home.pace).toEqual({ text: "$464 spent so far, usually $70 by Friday.", ratio: 46_363 / 6_975 });
  });
});

describe("buildHome states", () => {
  it("is first-run with no live connections", () => {
    expect(buildHome(data({ items: [] }), [], s.now).kind).toBe("first-run");
    expect(buildHome(data({ items: [item({ status: "revoked" })] }), [], s.now).kind).toBe("first-run");
  });

  it("holds the number back until every connection has its full history", () => {
    const home = buildHome(data({ items: [item({ historicalUpdateComplete: false })] }), [], s.now);
    expect(home).toMatchObject({ kind: "learning", status: { banners: [{ text: "Loading 2 years of history from Chase.", action: null }] } });
  });

  it("an investments-only connection doesn't hold the number back", () => {
    const home = buildHome(data({ items: [item({}), item({ id: "f", products: ["investments"], historicalUpdateComplete: false })] }), [], s.now);
    expect(home.kind).toBe("ready");
  });

  it("marks the number as maybe off while a connection needs repair, with a Reconnect banner", () => {
    const home = buildHome(data({ items: [item({}), item({ id: "a", institution: "American Express", status: "needs_repair" })] }), [], s.now);
    expect(home).toMatchObject({
      kind: "ready",
      status: { banners: [{ itemId: "a", text: "American Express needs reconnecting.", action: "repair" }] },
      hero: { mayBeOff: true },
    });
  });

  it("reports sync time from working connections only; a broken one has its banner instead", () => {
    const home = buildHome(data({ items: [item({}), item({ id: "t", institution: "Tartan Bank", status: "needs_repair", lastSyncedAt: null })] }), [], s.now);
    expect(home).toMatchObject({ status: { text: "Synced 12 min ago" } });
  });

  it("reads Short and names the bill that causes it, with no filled ticks", () => {
    const accounts = s.accounts.map((a) => (a.id === IDS.checking ? { ...a, availableCents: 84_000 } : a));
    const home = buildHome(data({ accounts }), [], s.now);
    expect(home).toMatchObject({
      hero: { headline: "\u2212$51", words: "Short by $51 before Mint Mobile on Jan 2.", state: "short" },
      strip: { filled: 0 },
    });
  });

  it("reads Short against the cards when cash doesn't cover them", () => {
    const accounts = s.accounts.map((a) => (a.id === IDS.checking ? { ...a, availableCents: 50_000 } : a));
    const home = buildHome(data({ accounts }), [], s.now);
    expect(home).toMatchObject({ hero: { words: expect.stringMatching(/^Short by \$\d[\d,]* once the cards are paid\.$/) } });
  });

  it("says Tight under a week, and $/day when a next income date is set", () => {
    const accounts = s.accounts.map((a) => (a.id === IDS.checking ? { ...a, availableCents: 100_000 } : a));
    expect(buildHome(data({ accounts }), [], s.now)).toMatchObject({
      hero: { words: "Safe to spend. Tight: lasts about 4 days at your usual pace.", state: "tight" },
      strip: { filled: 4 },
    });
    const withIncome = buildHome(data({ settings: { ...s.settings, nextIncomeDate: "2026-12-28" } }), [], s.now);
    expect(withIncome).toMatchObject({ hero: { words: "Safe to spend. $101/day until Dec 28." } });
  });

  it("says just 'Safe to spend.' with no spending history, and has no pace yet", () => {
    const home = buildHome(data({ txs: [] }), [], s.now);
    expect(home).toMatchObject({ hero: { words: "Safe to spend." }, pace: { text: "$0 spent so far this week.", ratio: null } });
  });

  it("shows open alerts newest first", () => {
    const rows = [
      { id: "1", type: "large_charge", created_at: "2026-12-17T10:00:00Z", payload: { title: "Older", body: "b" } },
      { id: "2", type: "statement_due", created_at: "2026-12-18T10:00:00Z", payload: { title: "Newer", body: "c" } },
    ];
    const home = buildHome(data(), rows, s.now);
    expect(home.kind === "ready" && home.attention.map((a) => a.title)).toEqual(["Newer", "Older"]);
  });

  it("links each alert to where it can be acted on, worked out from its payload (older rows included)", () => {
    const rows = [
      { id: "1", type: "large_charge", created_at: "2026-12-18T10:00:00Z", payload: { title: "$310.00 at Skyward Air", body: "b", url: "/home", transactionId: "flight" } },
      { id: "2", type: "statement_due", created_at: "2026-12-17T10:00:00Z", payload: { title: "Gold 1004", body: "c", accountId: "acct-amex" } },
      { id: "3", type: "mystery", created_at: "2026-12-16T10:00:00Z", payload: { title: "Unknown", body: "" } },
    ];
    const home = buildHome(data(), rows, s.now);
    expect(home.kind === "ready" && home.attention.map((a) => a.href)).toEqual([
      "/activity?tx=flight",
      "/accounts?account=acct-amex",
      // Home linking to Home would be a dead end, so that row has no link.
      null,
    ]);
  });
});
