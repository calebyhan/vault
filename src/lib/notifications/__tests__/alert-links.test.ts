import { describe, expect, it } from "vitest";
import { parseActivityParams } from "@/lib/activity/params";
import { alertHref } from "../alert-links";

describe("alertHref: where an alert takes me", () => {
  it("large charge opens that transaction's sheet in Activity", () => {
    expect(alertHref("large_charge", { transactionId: "flight" })).toBe("/activity?tx=flight");
  });

  it("possible duplicate opens Activity on that merchant over the two days", () => {
    const href = alertHref("possible_duplicate", {
      transactionIds: ["books-1", "books-2"],
      merchantKey: "campus bookstore",
      from: "2026-12-16",
      to: "2026-12-17",
    });
    const url = new URL(href, "https://vault.test");
    expect(url.pathname).toBe("/activity");
    // The link is read back by Activity's own parser, so the filter it lands on is exactly this.
    expect(parseActivityParams(Object.fromEntries(url.searchParams))).toMatchObject({
      merchant: "campus bookstore",
      range: "custom",
      from: "2026-12-16",
      to: "2026-12-17",
    });
  });

  it("a duplicate recorded before M5 (no merchant or dates) opens the later charge", () => {
    expect(alertHref("possible_duplicate", { transactionIds: ["books-1", "books-2"] })).toBe("/activity?tx=books-2");
  });

  it("statement due and high utilization open the card's account sheet", () => {
    expect(alertHref("statement_due", { accountId: "acct-amex" })).toBe("/accounts?account=acct-amex");
    expect(alertHref("high_utilization", { accountId: "acct-freedom" })).toBe("/accounts?account=acct-freedom");
  });

  it("price increase opens its row on Recurring", () => {
    expect(alertHref("price_increase", { streamId: "stream-spotify" })).toBe("/recurring#stream-stream-spotify");
  });

  it("connection broken opens Accounts, where Reconnect is", () => {
    expect(alertHref("connection_broken", { itemId: "item-1" })).toBe("/accounts");
  });

  it("weekly recap opens the recap on Home", () => {
    expect(alertHref("weekly_recap", {})).toBe("/home#recap");
  });

  it("falls back to the type's page when the payload lacks the id, and to Home for an unknown type", () => {
    expect(alertHref("large_charge", {})).toBe("/activity");
    expect(alertHref("statement_due", { accountId: 42 })).toBe("/accounts");
    expect(alertHref("price_increase", {})).toBe("/recurring");
    expect(alertHref("something_new", { transactionId: "x" })).toBe("/home");
  });

  it("encodes ids so a payload can't break out of the URL", () => {
    expect(alertHref("large_charge", { transactionId: "a&b=c#d" })).toBe("/activity?tx=a%26b%3Dc%23d");
    expect(alertHref("statement_due", { accountId: "../x?y" })).toBe("/accounts?account=..%2Fx%3Fy");
  });
});
