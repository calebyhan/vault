import { describe, expect, it } from "vitest";
import { ALERT_TYPES, buildPushPayload, shouldDeliver, type NotificationPreferences } from "../notifications/push";

function prefs(overrides: Partial<NotificationPreferences> = {}): NotificationPreferences {
  return {
    enabled: true,
    statement_due_enabled: true,
    high_utilization_enabled: true,
    price_increase_enabled: true,
    large_charge_enabled: true,
    possible_duplicate_enabled: true,
    refund_overdue_enabled: true,
    connection_broken_enabled: true,
    consent_expiring_enabled: true,
    snapshot_missed_enabled: true,
    weekly_recap_enabled: true,
    ...overrides,
  };
}

describe("shouldDeliver", () => {
  it("delivers nothing without a preferences row or with push turned off", () => {
    expect(shouldDeliver(null, "test")).toBe(false);
    expect(shouldDeliver(prefs({ enabled: false }), "test")).toBe(false);
    expect(shouldDeliver(prefs({ enabled: false }), "large_charge")).toBe(false);
  });

  it("delivers a test push whenever push is on", () => {
    expect(shouldDeliver(prefs(), "test")).toBe(true);
  });

  it.each(ALERT_TYPES)("honors the %s toggle", (type) => {
    expect(shouldDeliver(prefs(), type)).toBe(true);
    expect(shouldDeliver(prefs({ [`${type}_enabled`]: false }), type)).toBe(false);
  });
});

describe("buildPushPayload", () => {
  it("tags by kind and dedupe key so a repeat replaces the old notification", () => {
    const payload = JSON.parse(
      buildPushPayload(
        { kind: "test", dedupeKey: "abc", title: "Vault", body: "Test push", url: "/settings" },
        new Date("2026-12-17T12:00:00Z")
      )
    );
    expect(payload).toEqual({
      title: "Vault",
      body: "Test push",
      url: "/settings",
      tag: "test:abc",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      timestamp: Date.parse("2026-12-17T12:00:00Z"),
    });
  });
});
