import { describe, expect, it } from "vitest";
import { syncOutcomeMessage, type SyncItemResult } from "../sync-outcome";

const r = (institution: string, outcome: SyncItemResult["outcome"], added = 0, refreshed = false): SyncItemResult => ({ institution, outcome, added, refreshed });

describe("syncOutcomeMessage: what Sync now says when it's done", () => {
  it("counts new transactions", () => {
    expect(syncOutcomeMessage([r("Chase", "synced", 2), r("Amex", "synced", 1)])).toEqual({ text: "Synced. 3 new transactions.", error: false });
    expect(syncOutcomeMessage([r("Chase", "synced", 1)])).toEqual({ text: "Synced. 1 new transaction.", error: false });
  });

  it("says the banks were asked for anything newer, which arrives later by webhook", () => {
    expect(syncOutcomeMessage([r("Chase", "synced", 0, true)])).toEqual({ text: "Synced. Asked your banks for anything newer.", error: false });
  });

  it("says 'Synced just now' when nothing changed and no refresh was due (the hourly cooldown)", () => {
    expect(syncOutcomeMessage([r("Chase", "synced"), r("Fidelity", "stale")])).toEqual({ text: "Synced just now.", error: false });
  });

  it("treats a sync already running elsewhere as fine", () => {
    expect(syncOutcomeMessage([r("Chase", "deferred")])).toEqual({ text: "Synced just now.", error: false });
  });

  it("names a connection that needs reconnecting, first", () => {
    expect(syncOutcomeMessage([r("Chase", "synced", 4), r("American Express", "needs_repair")])).toEqual({
      text: "American Express needs reconnecting.",
      error: true,
    });
    expect(syncOutcomeMessage([r("Chase", "needs_repair"), r("Amex", "needs_repair")]).text).toBe("Chase and Amex need reconnecting.");
    expect(syncOutcomeMessage([r("A", "needs_repair"), r("B", "needs_repair"), r("C", "needs_repair")]).text).toBe("3 connections need reconnecting.");
  });

  it("names a bank that didn't sync instead of claiming it did", () => {
    expect(syncOutcomeMessage([r("Chase", "synced", 2), r("Bank of America", "error")])).toEqual({
      text: "Bank of America didn’t sync. It’ll try again on its own.",
      error: true,
    });
    expect(syncOutcomeMessage([r("Chase", "timeout"), r("Amex", "error")]).text).toBe("Chase and Amex didn’t sync. They’ll try again on their own.");
  });

  it("with no connections, says there's nothing to sync", () => {
    expect(syncOutcomeMessage([])).toEqual({ text: "No banks linked yet.", error: false });
  });
});
