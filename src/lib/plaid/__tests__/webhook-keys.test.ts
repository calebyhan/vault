import { describe, expect, it, vi } from "vitest";
import { cachedKeyLookup, KEY_TTL_MS, MAX_LOOKUPS_PER_MINUTE } from "../webhook-keys";

const kid = (n: number) => `6c5516e1-92dc-479e-a8ff-${String(n).padStart(12, "0")}`;
const KEY = { jwk: { kty: "EC" }, expiredAt: null };

function setup(found = true) {
  let now = 1_000_000;
  const fetchKey = vi.fn(async () => (found ? KEY : null));
  return { fetchKey, lookup: cachedKeyLookup(fetchKey, () => now), wait: (ms: number) => (now += ms) };
}

// Anyone can post a webhook naming any key id, and each unknown one costs a call to Plaid.
describe("cachedKeyLookup", () => {
  it("asks Plaid once per key a day", async () => {
    const { fetchKey, lookup, wait } = setup();
    expect(await lookup(kid(1))).toBe(KEY);
    expect(await lookup(kid(1))).toBe(KEY);
    expect(fetchKey).toHaveBeenCalledTimes(1);
    wait(KEY_TTL_MS);
    await lookup(kid(1));
    expect(fetchKey).toHaveBeenCalledTimes(2);
  });

  it("never asks about an id that can't be Plaid's", async () => {
    const { fetchKey, lookup } = setup();
    for (const bad of ["", "kid-1", "../x", "a".repeat(5000)]) expect(await lookup(bad)).toBeNull();
    expect(fetchKey).not.toHaveBeenCalled();
  });

  it("stops asking after a burst of made-up ids, still knows cached keys, and recovers", async () => {
    const { fetchKey, lookup, wait } = setup();
    await lookup(kid(0));
    for (let n = 1; n < MAX_LOOKUPS_PER_MINUTE; n++) await lookup(kid(n));
    await expect(lookup(kid(99))).rejects.toThrow(/too many/i);
    expect(fetchKey).toHaveBeenCalledTimes(MAX_LOOKUPS_PER_MINUTE);
    expect(await lookup(kid(0))).toBe(KEY);
    wait(60_000);
    expect(await lookup(kid(99))).toBe(KEY);
  });

  it("counts failed and unknown lookups too", async () => {
    const { lookup } = setup(false);
    for (let n = 0; n < MAX_LOOKUPS_PER_MINUTE; n++) expect(await lookup(kid(n))).toBeNull();
    await expect(lookup(kid(99))).rejects.toThrow(/too many/i);
  });
});
