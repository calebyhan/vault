import { describe, expect, it } from "vitest";
import { syncedLabel } from "../synced";

const NOW = Date.parse("2026-12-18T17:00:00Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();

describe("syncedLabel", () => {
  it.each([
    [null, "Not synced yet"],
    [ago(20_000), "Synced just now"],
    [ago(12 * 60_000), "Synced 12 min ago"],
    [ago(3 * 3_600_000), "Synced 3 hr ago"],
    [ago(26 * 3_600_000), "Synced yesterday"],
    [ago(5 * 86_400_000), "Synced Dec 13"],
  ])("%s → %s", (iso, label) => {
    expect(syncedLabel(iso, NOW, "America/New_York")).toBe(label);
  });
});
