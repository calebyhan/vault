import { describe, expect, it } from "vitest";
import { MAX_ITEMS, RESERVED_SLOTS, slotDecision } from "../item-guard";

describe("slotDecision", () => {
  it("knows the Trial plan's budget", () => {
    expect(MAX_ITEMS).toBe(10);
    expect(RESERVED_SLOTS).toBe(2);
  });

  it("allows a new Item while fewer than 8 exist and names the slot it uses", () => {
    expect(slotDecision(0)).toMatchObject({ allowed: true, nextSlot: 1 });
    expect(slotDecision(4)).toMatchObject({ allowed: true, nextSlot: 5, confirm: "This uses slot 5 of 10." });
    expect(slotDecision(7)).toMatchObject({ allowed: true, nextSlot: 8 });
  });

  it("refuses at 8, keeping 2 slots in reserve", () => {
    expect(slotDecision(8)).toMatchObject({ allowed: false, nextSlot: null });
    expect(slotDecision(8).reason).toMatch(/reserve/);
    expect(slotDecision(10).allowed).toBe(false);
  });

  it("summarizes the meter", () => {
    expect(slotDecision(4).meter).toBe("4 of 10 connections used, 2 held in reserve");
  });

  it("rejects nonsense counts", () => {
    expect(() => slotDecision(-1)).toThrow();
    expect(() => slotDecision(1.5)).toThrow();
  });
});
