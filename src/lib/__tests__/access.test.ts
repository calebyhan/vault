import { describe, expect, it } from "vitest";
import { decideAccess, isPublicPath } from "../auth/access";

const ME = "11111111-1111-4111-8111-111111111111";
const SOMEONE_ELSE = "22222222-2222-4222-8222-222222222222";

describe("isPublicPath", () => {
  it.each([
    "/login",
    "/auth/callback",
    "/api/plaid/webhook",
    "/api/cron/notifications",
    "/api/cron/snapshot",
  ])("treats %s as public", (path) => {
    expect(isPublicPath(path)).toBe(true);
  });

  it.each([
    "/",
    "/home",
    "/settings",
    "/api/notifications/subscriptions",
    "/api/plaid/exchange",
    "/api/plaid/link-token",
    "/api/cron",
    "/loginx",
    "/login-evil",
    "/auth/callbackx",
    "/api/plaid/webhookx",
  ])("does not treat %s as public", (path) => {
    expect(isPublicPath(path)).toBe(false);
  });
});

describe("decideAccess", () => {
  const base = { allowedUserId: ME, isProduction: true };

  it("lets public paths through without a session", () => {
    expect(decideAccess({ ...base, pathname: "/login", userId: null })).toEqual({ kind: "allow" });
    expect(decideAccess({ ...base, pathname: "/api/cron/notifications", userId: null })).toEqual({ kind: "allow" });
  });

  it("lets public paths through for any session, so a rejected user can still reach the login page", () => {
    expect(decideAccess({ ...base, pathname: "/login", userId: SOMEONE_ELSE })).toEqual({ kind: "allow" });
  });

  it("sends a signed-out page request to /login", () => {
    expect(decideAccess({ ...base, pathname: "/home", userId: null })).toEqual({ kind: "login" });
  });

  it("answers a signed-out API request with 401 instead of a redirect", () => {
    expect(decideAccess({ ...base, pathname: "/api/notifications/subscriptions", userId: null })).toEqual({
      kind: "unauthorized",
    });
  });

  it("allows the one allowed user", () => {
    expect(decideAccess({ ...base, pathname: "/home", userId: ME })).toEqual({ kind: "allow" });
  });

  it("signs out and forbids any other user", () => {
    expect(decideAccess({ ...base, pathname: "/home", userId: SOMEONE_ELSE })).toEqual({ kind: "forbidden" });
    expect(decideAccess({ ...base, pathname: "/api/plaid/exchange", userId: SOMEONE_ELSE })).toEqual({
      kind: "forbidden",
    });
  });

  it("fails closed in production when ALLOWED_USER_ID is missing", () => {
    expect(decideAccess({ pathname: "/home", userId: ME, allowedUserId: null, isProduction: true })).toEqual({
      kind: "forbidden",
    });
    expect(decideAccess({ pathname: "/home", userId: ME, allowedUserId: "", isProduction: true })).toEqual({
      kind: "forbidden",
    });
  });

  it("allows any signed-in user in local development when ALLOWED_USER_ID is unset", () => {
    expect(decideAccess({ pathname: "/home", userId: ME, allowedUserId: null, isProduction: false })).toEqual({
      kind: "allow",
    });
  });

  it("still enforces ALLOWED_USER_ID in development when it is set", () => {
    expect(decideAccess({ pathname: "/home", userId: SOMEONE_ELSE, allowedUserId: ME, isProduction: false })).toEqual({
      kind: "forbidden",
    });
  });

  it("treats surrounding whitespace in ALLOWED_USER_ID as a typo, not a different id", () => {
    expect(decideAccess({ pathname: "/home", userId: ME, allowedUserId: ` ${ME}\n`, isProduction: true })).toEqual({
      kind: "allow",
    });
  });
});
