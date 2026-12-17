import { describe, expect, it } from "vitest";
import { findEnvFiles, findLeaks } from "./fixture-leaks.mjs";

describe("findLeaks", () => {
  it("passes Sandbox-shaped data", () => {
    const sandbox = JSON.stringify({
      access_token: "access-sandbox-8ab976e6-64bc-4b38-98f7-731e7a349970",
      public_token: "public-sandbox-b0e2c4ee-a763-4df5-bfe9-46a46bce993d",
      account_id: "BxBXxLj1m4HMXBm9WZZmCWVbPjX16EHwv99vp",
      mask: "0000",
      amount: 12.99,
      date: "2026-12-01",
      timestamp_ms: 1797542789123,
    });
    expect(findLeaks(sandbox)).toEqual([]);
  });

  it.each([
    ["a bare 16-digit number", '{"account":"4111111111111111"}'],
    ["a 16-digit number grouped by spaces", "card 4111 1111 1111 1111 on file"],
    ["a 16-digit number grouped by dashes", "4111-1111-1111-1111"],
    ["a Production access token", '"access_token":"access-production-8ab976e6-64bc"'],
    ["a Production public token", "public-production-b0e2c4ee"],
  ])("flags %s", (_label, text) => {
    expect(findLeaks(text).length).toBeGreaterThan(0);
  });

  it("does not flag longer digit runs that can't be a card or account number of 16 digits", () => {
    expect(findLeaks("id 12345678901234567890 end")).toEqual([]);
  });

  it("reports the line number", () => {
    const leaks = findLeaks("ok\nok\naccess-production-x");
    expect(leaks[0].line).toBe(3);
  });
});

describe("findEnvFiles", () => {
  it("flags tracked .env files anywhere in the tree", () => {
    expect(findEnvFiles([".env", "a/.env.local", ".env.production", "src/env.ts", "docs/environment.md"])).toEqual([
      ".env",
      "a/.env.local",
      ".env.production",
    ]);
  });
});
