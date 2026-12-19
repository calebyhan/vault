import { describe, expect, it } from "vitest";
import { consentAlerts, consentNotice, type ConsentItem } from "../consent";

// Friday Dec 18, 2026, 12:00 in New York.
const now = new Date("2026-12-18T17:00:00Z");
const tz = "America/New_York";
const item = (consentExpiresAt: string | null, overrides: Partial<ConsentItem> = {}): ConsentItem => ({
  id: "item-chase",
  institution: "Chase",
  status: "ok",
  consentExpiresAt,
  ...overrides,
});

describe("consentNotice: the banner on Home and Accounts", () => {
  it("says nothing when the bank doesn't expire consent, or it's more than 14 days away", () => {
    expect(consentNotice(item(null), now, tz)).toBeNull();
    expect(consentNotice(item("2027-01-02T05:00:00Z"), now, tz)).toBeNull(); // Jan 2 local: 15 days
  });

  it("from 14 days out, says when access ends", () => {
    expect(consentNotice(item("2027-01-01T05:00:00Z"), now, tz)).toEqual({ text: "Chase access ends Jan 1. Renew it to keep syncing.", daysLeft: 14 });
  });

  it("says the day by name in the last week, then tomorrow and today, in my time zone", () => {
    expect(consentNotice(item("2026-12-21T15:00:00Z"), now, tz)?.text).toBe("Chase access ends Monday. Renew it to keep syncing.");
    expect(consentNotice(item("2026-12-19T15:00:00Z"), now, tz)?.text).toBe("Chase access ends tomorrow. Renew it to keep syncing.");
    // 03:00 UTC on Dec 19 is still Dec 18 in New York.
    expect(consentNotice(item("2026-12-19T03:00:00Z"), now, tz)).toEqual({ text: "Chase access ends today. Renew it to keep syncing.", daysLeft: 0 });
  });

  it("past the date but not yet broken, says it ended", () => {
    expect(consentNotice(item("2026-12-10T15:00:00Z"), now, tz)).toEqual({ text: "Chase access ended Dec 10. Renew it to keep syncing.", daysLeft: -8 });
  });

  it("leaves a broken or revoked connection to its own banner", () => {
    expect(consentNotice(item("2026-12-21T15:00:00Z", { status: "needs_repair" }), now, tz)).toBeNull();
    expect(consentNotice(item("2026-12-21T15:00:00Z", { status: "revoked" }), now, tz)).toBeNull();
  });

  it("ignores a date it can't read", () => {
    expect(consentNotice(item("not a date"), now, tz)).toBeNull();
  });
});

describe("consentAlerts: one push a week out", () => {
  it("fires within 7 days, keyed by item and expiry date so a renewal can warn again", () => {
    const alerts = consentAlerts([item("2026-12-21T15:00:00Z"), item("2027-01-01T05:00:00Z", { id: "item-amex", institution: "American Express" })], now, tz);
    expect(alerts).toEqual([
      {
        type: "consent_expiring",
        dedupeKey: "item-chase:2026-12-21",
        title: "Chase access ends Monday",
        body: "Renew it in Accounts to keep syncing. Renewing doesn’t use a connection slot.",
        url: "/accounts",
        payload: { itemId: "item-chase", expiresAt: "2026-12-21T15:00:00Z" },
      },
    ]);
  });

  it("fires at exactly 7 days, not 8, and not once it has ended", () => {
    expect(consentAlerts([item("2026-12-25T15:00:00Z")], now, tz)).toHaveLength(1);
    expect(consentAlerts([item("2026-12-26T15:00:00Z")], now, tz)).toHaveLength(0);
    expect(consentAlerts([item("2026-12-10T15:00:00Z")], now, tz)).toHaveLength(0);
  });

  it("never for a broken connection, which already has its own alert", () => {
    expect(consentAlerts([item("2026-12-21T15:00:00Z", { status: "needs_repair" })], now, tz)).toEqual([]);
  });
});
