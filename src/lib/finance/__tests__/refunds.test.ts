import { describe, expect, it } from "vitest";
import { makeTx } from "@/test/factories";
import { refundAlerts, refundStatuses, type TrackedCharge } from "../refunds";
import type { FinTx } from "../types";

const TODAY = "2026-12-18";
const charge = (id: string, cents: number, o: Partial<FinTx> = {}, expectedBy = "2026-12-30"): TrackedCharge => ({
  tx: makeTx({ id, date: "2026-12-05", amountCents: cents, merchantKey: "amazon", merchantName: "Amazon", ...o }),
  expectedBy,
  alertId: `plaid-${id}`,
});
const credit = (id: string, cents: number, date: string, o: Partial<FinTx> = {}) =>
  makeTx({ id, date, amountCents: -cents, merchantKey: "amazon", merchantName: "Amazon", ...o });
const status = (tracked: TrackedCharge[], credits: FinTx[], id = tracked[0].tx.id) => refundStatuses(tracked, credits, TODAY).get(id)!;

describe("whether a refund arrived", () => {
  it("settles on the same amount back from the same merchant, on or after the charge", () => {
    expect(status([charge("a", 4_599)], [credit("r", 4_599, "2026-12-14")])).toEqual({
      state: "arrived",
      expectedBy: "2026-12-30",
      refund: { name: "Amazon", cents: 4_599, date: "2026-12-14" },
      maybe: null,
    });
    expect(status([charge("a", 4_599)], [credit("r", 4_599, "2026-12-05")]).state).toBe("arrived");
    expect(status([charge("a", 4_599)], [credit("r", 4_599, "2026-12-04")])).toMatchObject({ state: "waiting", maybe: null });
  });

  it("goes by the day each was made, not posted", () => {
    const late = charge("a", 4_599, { date: "2026-12-08", authorizedDate: "2026-12-05" });
    expect(status([late], [credit("r", 4_599, "2026-12-09", { authorizedDate: "2026-12-06" })]).state).toBe("arrived");
  });

  it("uses one refund for one charge: the oldest first", () => {
    const two = [charge("newer", 2_000, { date: "2026-12-08" }), charge("older", 2_000, { date: "2026-12-02" })];
    const statuses = refundStatuses(two, [credit("r", 2_000, "2026-12-10")], TODAY);
    expect(statuses.get("older")!.state).toBe("arrived");
    expect(statuses.get("newer")).toMatchObject({ state: "waiting", maybe: null });
    const both = refundStatuses(two, [credit("r1", 2_000, "2026-12-10"), credit("r2", 2_000, "2026-12-11")], TODAY);
    expect([...both.values()].map((s) => s.state)).toEqual(["arrived", "arrived"]);
  });

  it("only asks about a different amount: part of an order, or another order altogether", () => {
    expect(status([charge("a", 30_000)], [credit("r", 1_200, "2026-12-14")])).toMatchObject({
      state: "waiting",
      refund: null,
      maybe: { name: "Amazon", cents: 1_200, date: "2026-12-14" },
    });
  });

  it("only asks about the same amount under another name, and never about pay or transfers", () => {
    const other = { merchantKey: "amzn mktp", merchantName: "AMZN Mktp" };
    expect(status([charge("a", 4_599)], [credit("r", 4_599, "2026-12-14", other)])).toMatchObject({ state: "waiting", maybe: { name: "AMZN Mktp" } });
    expect(status([charge("a", 4_599)], [credit("r", 4_599, "2026-12-14", { ...other, category: "INCOME" })]).maybe).toBeNull();
    for (const category of ["TRANSFER_IN", "LOAN_PAYMENTS"]) expect(status([charge("a", 4_599)], [credit("r", 4_599, "2026-12-14", { category })])).toMatchObject({ state: "waiting", maybe: null });
    // The bank calling a refund income doesn't hide it when the merchant and amount both match.
    expect(status([charge("a", 4_599)], [credit("r", 4_599, "2026-12-14", { category: "INCOME" })]).state).toBe("arrived");
  });

  it("asks about the likeliest one: the exact amount, then the latest from the merchant", () => {
    const credits = [credit("p1", 1_000, "2026-12-12"), credit("p2", 1_500, "2026-12-16"), credit("x", 4_599, "2026-12-10", { merchantKey: "amzn", merchantName: "AMZN" })];
    expect(status([charge("a", 4_599)], credits).maybe).toMatchObject({ name: "AMZN", cents: 4_599 });
    expect(status([charge("a", 4_599)], credits.slice(0, 2)).maybe).toMatchObject({ cents: 1_500 });
  });

  it("never matches two charges with no merchant to each other", () => {
    const bare = { merchantKey: null, merchantName: null, name: "MISC" };
    expect(status([charge("a", 500, bare)], [credit("r", 500, "2026-12-14", bare)])).toMatchObject({ state: "waiting", maybe: { name: "MISC" } });
  });

  it("is overdue the day after the date I gave, not on it", () => {
    expect(status([charge("a", 500, {}, "2026-12-18")], []).state).toBe("waiting");
    expect(status([charge("a", 500, {}, "2026-12-17")], []).state).toBe("overdue");
    expect(status([charge("a", 500, {}, "2026-12-17")], [credit("r", 500, "2026-12-18")]).state).toBe("arrived");
  });
});

describe("the nudge", () => {
  const alerts = (tracked: TrackedCharge[], credits: FinTx[]) => refundAlerts(tracked, refundStatuses(tracked, credits, TODAY), TODAY);

  it("comes once per date I set, and opens the charge", () => {
    expect(alerts([charge("a", 4_599, {}, "2026-12-15")], [])).toEqual([
      {
        type: "refund_overdue",
        dedupeKey: "plaid-a:2026-12-15",
        title: "No refund from Amazon yet",
        body: "You expected $45.99 back by Dec 15.",
        url: "/activity?tx=plaid-a",
        payload: { transactionId: "plaid-a", amountCents: 4_599, expectedBy: "2026-12-15" },
      },
    ]);
  });

  it("mentions a credit that might be it", () => {
    expect(alerts([charge("a", 4_599, {}, "2026-12-15")], [credit("r", 2_000, "2026-12-14")])[0].body).toBe(
      "You expected $45.99 back by Dec 15. $20.00 came from Amazon Dec 14: if that was it, you can stop waiting."
    );
  });

  it("stays quiet while waiting and once it arrives", () => {
    expect(alerts([charge("a", 4_599)], [])).toEqual([]);
    expect(alerts([charge("a", 4_599, {}, "2026-12-15")], [credit("r", 4_599, "2026-12-17")])).toEqual([]);
  });
});
