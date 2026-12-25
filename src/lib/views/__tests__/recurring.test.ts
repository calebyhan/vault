import { describe, expect, it } from "vitest";
import type { FinanceData } from "@/lib/queries/finance";
import { makeTx } from "@/test/factories";
import { collegeStudent, IDS } from "@/test/scenario";
import { buildRecurring } from "../recurring";

const s = collegeStudent();
const data = (overrides: Partial<FinanceData> = {}): FinanceData => ({
  ...s,
  items: [],
  quietHours: { start: "22:00", end: "08:00", timeZone: "America/New_York" },
  ...overrides,
});

describe("Recurring: the radar", () => {
  const view = buildRecurring(data(), [], s.now);

  it("totals active subscriptions per month and per year, quiet ones left out", () => {
    expect(view.totals).toEqual({ monthlyCents: 6_749, yearlyCents: 80_988 });
  });

  it("lists streams by yearly cost with their cadence, next charge and flags", () => {
    expect(view.rows.map((r) => [r.label, r.detail, r.flags])).toEqual([
      ["Mint Mobile", "Monthly, next Jan 2", []],
      ["Iron Gym", "Monthly, last charged Sep 15", ["Quiet: probably cancelled"]],
      ["Spotify", "Monthly, next Dec 28", ["Price up from 11.99"]],
      ["Notion", "Monthly, next Jan 5", ["New"]],
    ]);
    expect(view.rows.find((r) => r.label === "Spotify")).toMatchObject({ streamId: IDS.spotify, lastCents: 1_299, yearlyCents: 14_988, quiet: false, userStatus: null });
  });
});

describe("Recurring: income", () => {
  it("shows the last 3 months, newest first, income against spending", () => {
    const view = buildRecurring(data(), [], s.now);
    expect(view.income.map((m) => [m.label, m.incomeCents, m.spendingCents])).toEqual([
      ["December", 30_000 + 38_800, 72_523],
      ["November", 30_000 + 41_250, expect.any(Number)],
      ["October", 0, expect.any(Number)],
    ]);
  });

  it("groups deposits by source, marks person-to-person sources so they can get a name, and uses my alias", () => {
    const plain = buildRecurring(data(), [], s.now).income[0].sources;
    expect(plain.map((src) => [src.label, src.kind, src.totalCents])).toEqual([
      ["CAMPUS DINING PAYROLL", "direct", 38_800],
      ["ZELLE FROM J DOE", "person", 30_000],
    ]);
    const named = buildRecurring(data(), [{ merchantKey: "zelle from j doe", alias: "Parents" }], s.now).income[0].sources;
    expect(named.find((src) => src.kind === "person")).toMatchObject({ label: "Parents", alias: "Parents", merchantKey: "zelle from j doe" });
  });

  it("keeps a deposit I marked 'not income' visible (to undo) but out of the total", () => {
    const txs = s.txs.map((t) => (t.id === "zelle-dec" ? { ...t, incomeOverride: false } : t));
    const december = buildRecurring(data({ txs }), [], s.now).income[0];
    expect(december.incomeCents).toBe(38_800);
    const zelle = december.sources.find((src) => src.kind === "person")!;
    expect(zelle.totalCents).toBe(0);
    expect(zelle.deposits).toEqual([{ id: "zelle-dec", date: "2026-12-01", amountCents: 30_000, counted: false }]);
  });

  it("counts a deposit in the month it was made, as spending is", () => {
    const pay = makeTx({ id: "late-pay", accountId: IDS.checking, date: "2026-12-01", authorizedDate: "2026-11-30", amountCents: -5_000, name: "LATE PAYROLL", merchantName: null, merchantKey: "late payroll", category: "INCOME" });
    const [december, november] = buildRecurring(data({ txs: [...s.txs, pay] }), [], s.now).income;
    expect([december.incomeCents, november.incomeCents]).toEqual([68_800, 76_250]);
  });

  it("never lists moves between my own accounts or card payments as deposits", () => {
    const ids = buildRecurring(data(), [], s.now).income.flatMap((m) => m.sources.flatMap((src) => src.deposits.map((d) => d.id)));
    expect(ids).not.toContain("savings-in");
    expect(ids).not.toContain("freedom-pay-in");
    expect(ids).not.toContain("headphones-refund");
  });

  it("treats a Venmo payment that isn't a TRANSFER_IN as person-to-person too", () => {
    const venmo = makeTx({ id: "venmo", accountId: IDS.checking, date: "2026-12-12", amountCents: -2_500, name: "VENMO CASHOUT", merchantName: null, merchantKey: "venmo cashout", category: "INCOME" });
    const sources = buildRecurring(data({ txs: [...s.txs, venmo] }), [], s.now).income[0].sources;
    expect(sources.find((src) => src.merchantKey === "venmo cashout")?.kind).toBe("person");
  });
});
