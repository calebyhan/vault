import { describe, expect, it } from "vitest";
import type { SnapshotPoint } from "@/lib/finance/net-worth";
import { balanceHistory, chartPath, holdingsView, quantityLabel } from "../account-sheet";

const days = (n: number, value: (i: number) => Partial<SnapshotPoint>): SnapshotPoint[] =>
  Array.from({ length: n }, (_, i) => ({
    accountId: "a1",
    date: new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10),
    currentCents: 10_000 + i * 100,
    availableCents: null,
    ...value(i),
  }));

describe("balanceHistory", () => {
  it("shows nothing until 30 days of snapshots exist", () => {
    expect(balanceHistory(days(29, () => ({})), "depository")).toBeNull();
    expect(balanceHistory(days(30, () => ({})), "depository")?.points).toHaveLength(30);
  });

  it("uses the available balance for cash, falling back to current", () => {
    const h = balanceHistory(days(30, (i) => ({ availableCents: i === 0 ? null : 5_000 })), "depository")!;
    expect(h.points[0]).toEqual({ date: "2026-11-01", cents: 10_000 });
    expect(h.points[1]).toEqual({ date: "2026-11-02", cents: 5_000 });
  });

  it("charts what a card owes, and the range for the labels", () => {
    const h = balanceHistory(days(31, (i) => ({ currentCents: [300, 900, 100][i % 3] })), "credit")!;
    expect(h).toMatchObject({ lowCents: 100, highCents: 900, from: "2026-11-01", to: "2026-12-01" });
  });

  it("orders by date and skips days with no balance", () => {
    const snaps = days(32, (i) => ({ currentCents: i === 5 ? null : 1_000 })).reverse();
    const h = balanceHistory(snaps, "investment")!;
    expect(h.points).toHaveLength(31);
    expect(h.points[0].date).toBe("2026-11-01");
  });
});

describe("chartPath", () => {
  it("scales points across the box, highest value at the top", () => {
    const path = chartPath(
      [
        { date: "a", cents: 0 },
        { date: "b", cents: 100 },
        { date: "c", cents: 50 },
      ],
      200,
      100
    );
    expect(path).toBe("M0,100 L100,0 L200,50");
  });

  it("draws a flat line through the middle when nothing changed", () => {
    expect(chartPath([{ date: "a", cents: 7 }, { date: "b", cents: 7 }], 10, 10)).toBe("M0,5 L10,5");
  });
});

describe("holdingsView", () => {
  const rows = [
    { name: "Total Market Index", ticker: "VTI", quantity: 3.5, valueCents: 102_515, costBasisCents: 90_000, priceAsOf: "2026-12-16" },
    { name: "Cash", ticker: null, quantity: 120.12, valueCents: 12_012, costBasisCents: null, priceAsOf: null },
    { name: "Bond Fund", ticker: "BND", quantity: 10, valueCents: 72_000, costBasisCents: 75_000, priceAsOf: "2026-12-15" },
  ];

  it("sorts by value, with gain against cost basis when Plaid has it", () => {
    const view = holdingsView(rows);
    expect(view.rows.map((r) => r.name)).toEqual(["Total Market Index", "Bond Fund", "Cash"]);
    expect(view.rows[0]).toMatchObject({ valueCents: 102_515, gainCents: 12_515, gainPct: 13.9 });
    expect(view.rows[1]).toMatchObject({ gainCents: -3_000, gainPct: -4 });
    expect(view.rows[2]).toMatchObject({ gainCents: null, gainPct: null });
  });

  it("totals the value and dates the prices by the latest close", () => {
    expect(holdingsView(rows)).toMatchObject({ count: 3, totalCents: 186_527, pricesAsOf: "2026-12-16" });
    expect(holdingsView([]).pricesAsOf).toBeNull();
  });
});

describe("quantityLabel", () => {
  it("shows up to 4 decimals without trailing zeros", () => {
    expect(quantityLabel(3.5)).toBe("3.5");
    expect(quantityLabel(10)).toBe("10");
    expect(quantityLabel(0.123456)).toBe("0.1235");
    expect(quantityLabel(1234.5)).toBe("1,234.5");
    expect(quantityLabel(null)).toBe("");
  });
});
