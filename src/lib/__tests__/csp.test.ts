import { describe, expect, it } from "vitest";
import { contentSecurityPolicy } from "../security/csp";

const base = { nonce: "abc123", supabaseUrl: "https://project.supabase.co", plaidHost: "https://production.plaid.com", isDev: false };
const directives = (csp: string) => new Map(csp.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1)]));

describe("contentSecurityPolicy", () => {
  it("runs only scripts carrying this request's nonce, and what they load", () => {
    expect(directives(contentSecurityPolicy(base)).get("script-src")).toEqual(["'self'", "'nonce-abc123'", "'strict-dynamic'"]);
  });

  it("lets the page talk only to itself, Supabase and Plaid", () => {
    const d = directives(contentSecurityPolicy(base));
    expect(d.get("default-src")).toEqual(["'self'"]);
    expect(d.get("connect-src")).toEqual(["'self'", "https://project.supabase.co", "https://production.plaid.com"]);
    expect(d.get("frame-src")).toEqual(["https://cdn.plaid.com"]);
  });

  it("refuses framing, plugins, a changed base and foreign form targets", () => {
    const d = directives(contentSecurityPolicy(base));
    expect(d.get("frame-ancestors")).toEqual(["'none'"]);
    expect(d.get("object-src")).toEqual(["'none'"]);
    expect(d.get("base-uri")).toEqual(["'none'"]);
    expect(d.get("form-action")).toEqual(["'self'"]);
  });

  it("allows eval and the reload socket in development only", () => {
    expect(contentSecurityPolicy(base)).not.toMatch(/unsafe-eval|ws:/);
    const d = directives(contentSecurityPolicy({ ...base, isDev: true }));
    expect(d.get("script-src")).toContain("'unsafe-eval'");
    expect(d.get("connect-src")).toContain("ws:");
  });
});
