import { describe, expect, it } from "vitest";
import { makeStream, makeTx } from "@/test/factories";
import { collegeStudent, IDS } from "@/test/scenario";
import { radar } from "../radar";

const s = collegeStudent();
const today = "2026-12-18";

describe("subscription radar", () => {
  const result = radar(s.streams, s.txs, today);
  const row = (id: string) => result.rows.find((r) => r.streamId === id)!;

  it("lists active outflow streams by yearly cost, leaving out card payments and inflows", () => {
    expect(result.rows.map((r) => [r.streamId, r.yearlyCents])).toEqual([
      [IDS.phone, 54_000],
      [IDS.gym, 35_988],
      [IDS.spotify, 14_988],
      [IDS.notion, 12_000],
    ]);
  });

  it("flags Spotify's price going up, with the old and new price", () => {
    expect(row(IDS.spotify).priceUp).toEqual({ fromCents: 1_199, toCents: 1_299, date: "2026-11-28" });
    expect(row(IDS.phone).priceUp).toBeNull();
  });

  it("flags a stream first seen in the last 45 days as new, and one first seen 46 days ago as not", () => {
    expect(row(IDS.notion).isNew).toBe(true);
    expect(row(IDS.phone).isNew).toBe(false); // Nov 2 is 46 days back
  });

  it("flags the gym as quiet and leaves it out of the totals", () => {
    expect(row(IDS.gym).quiet).toBe(true);
    expect(result.yearlyTotalCents).toBe(54_000 + 14_988 + 12_000);
    expect(result.monthlyTotalCents).toBe(Math.round(80_988 / 12));
  });

  it("ignores a rise of 3% or less, and sorts unknown frequencies last", () => {
    const a = makeTx({ id: "a", date: "2026-11-01", amountCents: 10_000 });
    const b = makeTx({ id: "b", date: "2026-12-01", amountCents: 10_300 });
    const utility = makeStream({ id: "u", averageCents: 10_150, transactionIds: ["a", "b"] });
    const odd = makeStream({ id: "odd", frequency: "UNKNOWN", averageCents: 99_999 });
    const r = radar([odd, utility], [a, b], today);
    expect(r.rows.map((x) => x.streamId)).toEqual(["u", "odd"]);
    expect(r.rows[0].priceUp).toBeNull();
    expect(r.rows[1].yearlyCents).toBeNull();
  });

  it("isn't new without any known charge", () => {
    expect(radar([makeStream({ id: "x", transactionIds: [] })], [], today).rows[0].isNew).toBe(false);
  });
});

describe("radar edges", () => {
  it("labels a stream by merchant, then description, then a plain fallback", () => {
    const rows = radar(
      [
        makeStream({ id: "m", merchantName: "Hulu", averageCents: 300 }),
        makeStream({ id: "d", merchantName: null, description: "HULU*PLUS", averageCents: 200 }),
        makeStream({ id: "f", merchantName: null, description: null, averageCents: 100 }),
      ],
      [],
      today
    ).rows;
    expect(rows.map((r) => r.label)).toEqual(["Hulu", "HULU*PLUS", "Recurring charge"]);
  });

  it("ignores missing and refund rows when reading a stream's charges, and has no yearly cost without an average", () => {
    const refund = makeTx({ id: "r", date: "2026-12-10", amountCents: -999 });
    const charge = makeTx({ id: "c", date: "2026-12-11", amountCents: 999 });
    const row = radar([makeStream({ id: "x", averageCents: null, transactionIds: ["gone", "r", "c"] })], [refund, charge], today).rows[0];
    expect(row).toMatchObject({ yearlyCents: null, priceUp: null, isNew: true });
  });

  it("breaks yearly-cost ties by name", () => {
    const rows = radar([makeStream({ id: "b", merchantName: "Beta" }), makeStream({ id: "a", merchantName: "Alpha" })], [], today).rows;
    expect(rows.map((r) => r.label)).toEqual(["Alpha", "Beta"]);
  });
});
