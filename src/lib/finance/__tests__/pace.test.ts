import { describe, expect, it } from "vitest";
import { makeAccount, makeTx } from "@/test/factories";
import { collegeStudent } from "@/test/scenario";
import { weekPace } from "../pace";

const s = collegeStudent();

describe("this week's pace", () => {
  it("sums spending Monday through today and compares with the 8-week average to the same weekday", () => {
    expect(weekPace(s.txs, s.accounts, "2026-12-18")).toEqual({
      weekStart: "2026-12-14",
      throughDay: "Friday",
      spentCents: 2_340 + 1_485 + 2_340 + 31_000 + 4_599 + 4_599,
      usualCents: 6_975,
      weeksOfHistory: 8,
    });
  });

  it("starts the week on Monday even when today is Sunday", () => {
    expect(weekPace([], s.accounts, "2026-12-20")).toMatchObject({ weekStart: "2026-12-14", throughDay: "Sunday" });
  });

  it("averages only the weeks that have history", () => {
    const accounts = [makeAccount({ id: "c" })];
    const lastWeek = makeTx({ accountId: "c", date: "2026-12-08", amountCents: 4_000 });
    expect(weekPace([lastWeek], accounts, "2026-12-18")).toMatchObject({ usualCents: 4_000, weeksOfHistory: 1 });
    expect(weekPace([], accounts, "2026-12-18")).toMatchObject({ spentCents: 0, usualCents: null, weeksOfHistory: 0 });
  });
});
