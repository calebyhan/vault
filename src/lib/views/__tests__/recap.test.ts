import { describe, expect, it } from "vitest";
import { recapFacts } from "@/lib/finance/recap-facts";
import { collegeStudent } from "@/test/scenario";
import { buildRecapCard, recapWeekLabel, type RecapRow } from "../recap";

const s = collegeStudent();
const facts = (weekStart: string) =>
  recapFacts({ accounts: s.accounts, txs: s.txs, streams: s.streams, liabilities: s.liabilities, snapshots: [], aliases: new Map(), historyStart: null, notes: [] }, weekStart);

const NY = "America/New_York";
const MONDAY = new Date("2026-12-21T14:00:00Z");

function row(overrides: Partial<RecapRow> = {}): RecapRow {
  return {
    week_start: "2026-12-14",
    status: "ready",
    body: "You spent $464 last week.",
    source: "template",
    model: null,
    facts: facts("2026-12-14"),
    regenerations: 0,
    ...overrides,
  };
}

describe("recapWeekLabel", () => {
  it("spans a month boundary", () => {
    expect(recapWeekLabel("2026-12-14")).toBe("Dec 14–20");
    expect(recapWeekLabel("2026-11-30")).toBe("Nov 30–Dec 6");
  });
});

describe("buildRecapCard", () => {
  it("is null with no recap yet", () => {
    expect(buildRecapCard([], MONDAY, NY)).toBeNull();
  });

  it("heads last week's recap 'Last week' and credits the template", () => {
    const card = buildRecapCard([row()], MONDAY, NY)!;
    expect(card).toMatchObject({
      weekStart: "2026-12-14",
      heading: "Last week, Dec 14–20",
      status: "ready",
      body: "You spent $464 last week.",
      footer: "Template · AI unavailable",
      regenerationsLeft: 3,
    });
  });

  it("names an older week by its dates, and credits the model by name", () => {
    const card = buildRecapCard([row({ week_start: "2026-12-07", source: "llm", model: "openai/gpt-oss-120b", facts: facts("2026-12-07") })], MONDAY, NY)!;
    expect(card.heading).toBe("Week of Dec 7–13");
    expect(card.footer).toBe("Written by gpt-oss-120b");
  });

  it("shows a waiting recap without numbers or regenerate", () => {
    const card = buildRecapCard([row({ status: "incomplete", body: "Last week's recap is waiting on fresh data.", facts: { reasons: [] } })], MONDAY, NY)!;
    expect(card).toMatchObject({ status: "incomplete", footer: null, numbers: [], regenerationsLeft: 0 });
  });

  it("counts down regenerations", () => {
    expect(buildRecapCard([row({ regenerations: 2 })], MONDAY, NY)!.regenerationsLeft).toBe(1);
    expect(buildRecapCard([row({ regenerations: 5 })], MONDAY, NY)!.regenerationsLeft).toBe(0);
  });

  it("lists up to 4 earlier ready recaps for reading back", () => {
    const rows = [
      row(),
      row({ week_start: "2026-12-07", facts: facts("2026-12-07"), body: "B" }),
      row({ week_start: "2026-11-30", status: "incomplete", body: "waiting", facts: { reasons: [] } }),
      row({ week_start: "2026-11-23", facts: facts("2026-11-23"), body: "C" }),
      row({ week_start: "2026-11-16", facts: facts("2026-11-16"), body: "D" }),
      row({ week_start: "2026-11-09", facts: facts("2026-11-09"), body: "E" }),
      row({ week_start: "2026-11-02", facts: facts("2026-11-02"), body: "F" }),
    ];
    expect(buildRecapCard(rows, MONDAY, NY)!.earlier).toEqual([
      { weekStart: "2026-12-07", heading: "Week of Dec 7–13", body: "B", footer: "Template · AI unavailable" },
      { weekStart: "2026-11-23", heading: "Week of Nov 23–29", body: "C", footer: "Template · AI unavailable" },
      { weekStart: "2026-11-16", heading: "Week of Nov 16–22", body: "D", footer: "Template · AI unavailable" },
      { weekStart: "2026-11-09", heading: "Week of Nov 9–15", body: "E", footer: "Template · AI unavailable" },
    ]);
  });
});

describe("the numbers sheet", () => {
  const numbers = buildRecapCard([row()], MONDAY, NY)!.numbers;
  const section = (title: string) => numbers.find((n) => n.title === title);

  it("starts with spending against usual", () => {
    expect(section("Spending")?.rows).toEqual([
      { label: "Spent", value: "$463.63" },
      { label: "Bills and subscriptions", value: "$0.00" },
      { label: "Everyday", value: "$463.63", note: "+349% vs usual" },
      { label: "Usual everyday week", value: "$103.30", note: "8 weeks" },
    ]);
  });

  it("compares categories with their usual week", () => {
    expect(section("By category")?.rows).toEqual([
      { label: "Travel", value: "$310.00", note: "usually $0.00" },
      { label: "Shopping", value: "$91.98", note: "usually $0.00" },
      { label: "Food and drink", value: "$61.65", note: "usually $103.30" },
    ]);
  });

  it("lists merchants with how often they charged", () => {
    expect(section("Top merchants")?.rows[2]).toEqual({ label: "DoorDash", value: "$46.80", note: "2 charges, usually 2 a week" });
    expect(section("Top merchants")?.rows[0]).toEqual({ label: "Skyward Air", value: "$310.00", note: "1 charge" });
  });

  it("looks ahead, and leaves out sections with nothing in them", () => {
    expect(section("Coming up")?.rows).toEqual([{ label: "Amex payment", value: "", note: "Mon, Dec 21" }]);
    expect(section("Came in")).toBeUndefined();
    expect(section("Net worth change")).toBeUndefined();
  });

  it("shows income and the net worth change when there are some", () => {
    const f = { ...facts("2026-12-07"), netWorthChange: { fromDate: "2026-12-06", toDate: "2026-12-13", cashCreditCents: -31_000, investmentsCents: 25_800 } };
    const n = buildRecapCard([row({ week_start: "2026-12-07", facts: f })], MONDAY, NY)!.numbers;
    expect(n.find((x) => x.title === "Came in")?.rows).toEqual([{ label: "Campus Dining Payroll", value: "$388.00", note: "Fri, Dec 11" }]);
    expect(n.find((x) => x.title === "Net worth change")?.rows).toEqual([
      { label: "Cash and cards", value: "−$310.00" },
      { label: "Investments", value: "+$258.00" },
    ]);
  });
});
