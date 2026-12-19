import { describe, expect, it } from "vitest";
import { recapDue, recapEligibility, type EligibilityItem } from "@/lib/ai/recap-eligibility";

const NY = "America/New_York";

describe("recapDue", () => {
  it("is due from 08:00 Monday local, for the week before", () => {
    expect(recapDue(new Date("2026-12-21T12:59:00Z"), NY)).toBeNull(); // 07:59 EST
    expect(recapDue(new Date("2026-12-21T13:00:00Z"), NY)).toEqual({ weekStart: "2026-12-14", cutoff: new Date("2026-12-23T13:00:00Z") });
  });

  it("stays due for the rest of the week, so a missed tick catches up", () => {
    expect(recapDue(new Date("2026-12-26T03:00:00Z"), NY)?.weekStart).toBe("2026-12-14"); // Fri 22:00 EST
    expect(recapDue(new Date("2026-12-28T04:59:00Z"), NY)?.weekStart).toBe("2026-12-14"); // Sun 23:59 EST
  });

  it("uses local Monday across the fall-back week (Nov 1, 2026)", () => {
    expect(recapDue(new Date("2026-11-02T12:59:00Z"), NY)).toBeNull(); // 07:59 EST
    expect(recapDue(new Date("2026-11-02T13:00:00Z"), NY)).toEqual({ weekStart: "2026-10-26", cutoff: new Date("2026-11-04T13:00:00Z") });
  });

  it("uses local Monday across the spring-forward week (Mar 8, 2026)", () => {
    expect(recapDue(new Date("2026-03-09T11:59:00Z"), NY)).toBeNull(); // 07:59 EDT
    expect(recapDue(new Date("2026-03-09T12:00:00Z"), NY)).toEqual({ weekStart: "2026-03-02", cutoff: new Date("2026-03-11T12:00:00Z") });
  });

  it("goes by the local date, not UTC's: Sunday night in New York is already Monday in UTC", () => {
    expect(recapDue(new Date("2026-12-21T02:00:00Z"), NY)?.weekStart).toBe("2026-12-07"); // Sun Dec 20 21:00 EST
  });
});

const NOW = new Date("2026-12-21T14:00:00Z"); // Mon 09:00 EST
const CUTOFF = new Date("2026-12-23T13:00:00Z");

function item(overrides: Partial<EligibilityItem> = {}): EligibilityItem {
  return {
    institution: "American Express",
    status: "ok",
    products: ["transactions", "liabilities"],
    historicalUpdateComplete: true,
    lastSyncedAt: "2026-12-21T06:00:00Z",
    ...overrides,
  };
}

describe("recapEligibility", () => {
  it("is ready when every transactions Item is ok, synced in the last day and fully backfilled", () => {
    expect(recapEligibility([item(), item({ institution: "Chase" })], NOW, CUTOFF, NY)).toEqual({ status: "ready", notes: [] });
  });

  it("waits, naming what's wrong, while before Wednesday 08:00", () => {
    const items = [
      item({ lastSyncedAt: "2026-12-17T20:00:00Z" }), // Thu 15:00 EST
      item({ institution: "Chase", status: "needs_repair" }),
      item({ institution: "Bank of America", historicalUpdateComplete: false }),
      item({ institution: "Tartan Bank", lastSyncedAt: null }),
    ];
    expect(recapEligibility(items, NOW, CUTOFF, NY)).toEqual({
      status: "wait",
      reasons: [
        "Amex hasn't synced since Thursday.",
        "Chase needs to be reconnected.",
        "BofA is still loading its history.",
        "Tartan Bank hasn't synced yet.",
      ],
    });
  });

  it("names the date when the last sync is over a week old", () => {
    expect(recapEligibility([item({ lastSyncedAt: "2026-12-10T15:00:00Z" })], NOW, CUTOFF, NY)).toEqual({
      status: "wait",
      reasons: ["Amex hasn't synced since Dec 10."],
    });
  });

  it("writes anyway from Wednesday 08:00, with the problems as notes", () => {
    const late = new Date("2026-12-23T13:00:00Z");
    expect(recapEligibility([item({ status: "needs_repair" })], late, CUTOFF, NY)).toEqual({
      status: "late",
      notes: ["Amex needs to be reconnected, so this recap may be missing its charges."],
    });
  });

  it("ignores revoked Items and ones without transactions (an investments-only Fidelity)", () => {
    const items = [item(), item({ status: "revoked", lastSyncedAt: null }), item({ institution: "Fidelity", products: ["investments"], lastSyncedAt: null })];
    expect(recapEligibility(items, NOW, CUTOFF, NY)).toEqual({ status: "ready", notes: [] });
  });

  it("counts a sync exactly 24 hours old as fresh", () => {
    expect(recapEligibility([item({ lastSyncedAt: "2026-12-20T14:00:00Z" })], NOW, CUTOFF, NY).status).toBe("ready");
    expect(recapEligibility([item({ lastSyncedAt: "2026-12-20T13:59:59Z" })], NOW, CUTOFF, NY).status).toBe("wait");
  });
});
