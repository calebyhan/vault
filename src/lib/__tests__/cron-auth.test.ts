import { describe, expect, it } from "vitest";
import { isCronAuthorized } from "../cron/auth";

const SECRET = "s3cret-value-that-is-long-enough";

describe("isCronAuthorized", () => {
  it("accepts the exact bearer secret", () => {
    expect(isCronAuthorized(`Bearer ${SECRET}`, SECRET, true)).toBe(true);
  });

  it.each([
    ["missing header", null],
    ["wrong secret, same length", `Bearer ${"x".repeat(SECRET.length)}`],
    ["wrong length", "Bearer short"],
    ["no Bearer prefix", SECRET],
    ["lowercase scheme", `bearer ${SECRET}`],
    ["trailing junk", `Bearer ${SECRET} `],
    ["empty", ""],
  ])("rejects %s", (_label, header) => {
    expect(isCronAuthorized(header, SECRET, true)).toBe(false);
  });

  it("rejects everything in production when no secret is configured", () => {
    expect(isCronAuthorized("Bearer ", "", true)).toBe(false);
    expect(isCronAuthorized(null, "", true)).toBe(false);
  });

  it("allows unauthenticated calls in local development when no secret is configured, as axis does", () => {
    expect(isCronAuthorized(null, "", false)).toBe(true);
  });

  it("still requires the secret in development once one is configured", () => {
    expect(isCronAuthorized(null, SECRET, false)).toBe(false);
  });
});
