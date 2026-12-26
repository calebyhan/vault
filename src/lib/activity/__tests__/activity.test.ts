import { describe, expect, it } from "vitest";
import { makeClassifier } from "@/lib/finance/classify";
import { collegeStudent, IDS } from "@/test/scenario";
import { categoryLabel, FILTER_CATEGORIES, PFC_PRIMARIES, sourceLabel, spendingGroupsOf } from "../categories";
import { dateBounds, filterHref, isFiltered, parseActivityParams, parseFocusParam, searchClause } from "../params";
import { groupDays } from "../view";

describe("activity filters in the URL", () => {
  it("reads every filter, ignoring junk", () => {
    const f = parseActivityParams({
      q: "  doordash  ",
      account: "11111111-1111-4111-8111-111111111111,not-an-id",
      cat: "FOOD_AND_DRINK,NOT_A_CATEGORY",
      range: "custom",
      from: "2026-12-01",
      to: "bad",
      flags: "pending,note,refund,bogus",
      transfers: "hidden",
      merchant: "doordash",
    });
    expect(f).toEqual({
      q: "doordash",
      accounts: ["11111111-1111-4111-8111-111111111111"],
      categories: ["FOOD_AND_DRINK"],
      range: "custom",
      from: "2026-12-01",
      to: null,
      pending: true,
      note: true,
      ai: false,
      refund: true,
      transfers: "hidden",
      merchant: "doordash",
    });
  });

  it("defaults to everything, unfiltered", () => {
    const f = parseActivityParams({});
    expect(f).toMatchObject({ q: "", accounts: [], categories: [], range: "all", transfers: "shown", merchant: null });
    expect(isFiltered(f)).toBe(false);
    expect(isFiltered({ ...f, pending: true })).toBe(true);
  });

  it("turns a range into dates in my calendar", () => {
    const f = parseActivityParams({});
    expect(dateBounds({ ...f, range: "this-month" }, "2026-12-18")).toEqual({ from: "2026-12-01", to: "2026-12-18" });
    expect(dateBounds({ ...f, range: "last-month" }, "2026-01-10")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(dateBounds({ ...f, range: "90d" }, "2026-12-18")).toEqual({ from: "2026-09-20", to: "2026-12-18" });
    expect(dateBounds({ ...f, range: "custom", from: "2026-11-01", to: null }, "2026-12-18")).toEqual({ from: "2026-11-01", to: null });
    expect(dateBounds(f, "2026-12-18")).toBeNull();
  });

  it("writes filters back to a stable, shareable URL", () => {
    const f = parseActivityParams({ cat: "TRAVEL" });
    expect(filterHref(f, { merchant: "doordash" })).toBe("/activity?cat=TRAVEL&merchant=doordash");
    expect(filterHref(f, { categories: [] })).toBe("/activity");
    expect(filterHref(f, { categories: [], refund: true })).toBe("/activity?flags=refund");
    expect(isFiltered({ ...f, categories: [], refund: true })).toBe(true);
  });
});

describe("the transaction an alert points at (?tx=)", () => {
  it("reads a Plaid or database id, and nothing that isn't one", () => {
    expect(parseFocusParam({ tx: "flight" })).toBe("flight");
    expect(parseFocusParam({ tx: ["Ab3_x-9", "other"] })).toBe("Ab3_x-9");
    expect(parseFocusParam({ tx: "11111111-1111-4111-8111-111111111111" })).toBe("11111111-1111-4111-8111-111111111111");
    expect(parseFocusParam({})).toBeNull();
    expect(parseFocusParam({ tx: "" })).toBeNull();
    expect(parseFocusParam({ tx: "a,b" })).toBeNull();
    expect(parseFocusParam({ tx: "x".repeat(129) })).toBeNull();
  });

  it("isn't a filter: it opens a sheet over whatever the list shows", () => {
    const f = parseActivityParams({ tx: "flight" });
    expect(isFiltered(f)).toBe(false);
    expect(filterHref(f)).toBe("/activity");
  });
});

describe("spending groups as filters", () => {
  it("accepts the groups Spending links to, beside the PFC primaries", () => {
    expect(parseActivityParams({ cat: "GROCERIES,RESTAURANTS,UNCATEGORIZED,TRAVEL" }).categories).toEqual(["GROCERIES", "RESTAURANTS", "UNCATEGORIZED", "TRAVEL"]);
    expect(FILTER_CATEGORIES.map(categoryLabel)).toEqual(expect.arrayContaining(["Food and drink", "Groceries", "Restaurants and other food", "Uncategorized"]));
    // An edit still picks from the bank's own list.
    expect(PFC_PRIMARIES).not.toContain("GROCERIES");
  });

  it("turns Food and drink into both of its groups", () => {
    expect(spendingGroupsOf(["FOOD_AND_DRINK", "TRAVEL"])).toEqual(["GROCERIES", "RESTAURANTS", "TRAVEL"]);
    expect(spendingGroupsOf(["FOOD_AND_DRINK", "GROCERIES"])).toEqual(["GROCERIES", "RESTAURANTS"]);
  });
});

describe("search", () => {
  it("matches merchant, bank description and note, and amounts when it looks like one", () => {
    expect(searchClause("door")).toBe("merchant_name.ilike.*door*,name.ilike.*door*,note.ilike.*door*");
    expect(searchClause("$14.85")).toBe("merchant_name.ilike.*$14.85*,name.ilike.*$14.85*,note.ilike.*$14.85*,amount.eq.14.85,amount.eq.-14.85");
  });

  it("strips characters that would change the query", () => {
    expect(searchClause("a,b(c)*%\\")).toBe("merchant_name.ilike.*abc*,name.ilike.*abc*,note.ilike.*abc*");
    expect(searchClause("  ")).toBeNull();
  });
});

describe("categories", () => {
  it("has plain names for every PFC primary, and says where a category came from", () => {
    expect(PFC_PRIMARIES).toContain("FOOD_AND_DRINK");
    expect(categoryLabel("FOOD_AND_DRINK")).toBe("Food and drink");
    expect(categoryLabel("LOAN_PAYMENTS")).toBe("Loan and card payments");
    expect(categoryLabel("SOMETHING_NEW")).toBe("Something new");
    expect(categoryLabel(null)).toBe("Uncategorized");
    expect(["bank", "ai", "rule", "override"].map(sourceLabel)).toEqual(["From bank data", "Guessed by AI", "Your rule", "Changed by you"]);
  });
});

describe("grouping into days", () => {
  const s = collegeStudent();
  const labels = new Map(s.accounts.map((a) => [a.id, `${a.institution === "American Express" ? "Amex" : a.institution} ${a.name} ${a.mask}`]));
  const rows = s.txs.filter((t) => t.date === "2026-12-16" || t.date === "2026-12-01" || t.date === "2026-12-17");
  const days = groupDays(rows, makeClassifier(s.txs, s.accounts), labels);

  it("groups newest day first, each with its spending total", () => {
    expect(days.map((d) => [d.heading, d.spentCents])).toEqual([
      ["Thu, Dec 17", 2_340 + 4_599],
      ["Wed, Dec 16", 1_485 + 31_000 + 4_599],
      ["Tue, Dec 1", 2_340],
    ]);
  });

  it("writes each row: merchant, category and account, amount and direction", () => {
    const pending = days[0].rows.find((r) => r.id === "dd-pending")!;
    expect(pending).toMatchObject({ merchant: "DoorDash", detail: "Food and drink, Amex Gold 1004", amountCents: 2_340, inflow: false, pending: true, muted: false });
    // Money from my parents counts as income, so it reads "Income" and isn't muted (plan's Activity mockup).
    const zelle = days[2].rows.find((r) => r.id === "zelle-dec")!;
    expect(zelle).toMatchObject({ merchant: "ZELLE FROM J DOE", detail: "Income, Chase Checking 2210", inflow: true, amountCents: 30_000, muted: false });
  });

  it("mutes moves between my own accounts and card payments", () => {
    const all = groupDays(s.txs.filter((t) => t.date === "2026-12-03"), makeClassifier(s.txs, s.accounts), labels)[0].rows;
    expect(all.every((r) => r.muted)).toBe(true);
    expect(all.map((r) => r.detail)).toEqual(["Loan and card payments, Chase Checking 2210", "Transfer in, Chase Freedom 7761"]);
  });

  it("puts a charge under the day it was made, not the day it posted", () => {
    const tx = { ...s.txs.find((t) => t.id === "chipotle-now")!, date: "2026-12-17", authorizedDate: "2026-12-15" };
    expect(groupDays([tx], makeClassifier([tx], s.accounts), labels).map((d) => d.date)).toEqual(["2026-12-15"]);
  });

  it("keeps the order within a day stable: larger amounts first", () => {
    expect(days[1].rows.map((r) => r.id)).toEqual(["flight", "books-1", "chipotle-now"]);
  });

  it("labels an unknown account plainly", () => {
    const [day] = groupDays([{ ...rows[0], accountId: IDS.brokerage }], makeClassifier([], []), new Map());
    expect(day.rows[0].detail).toMatch(/, Account$/);
  });
});
