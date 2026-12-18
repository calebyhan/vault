import { describe, expect, it } from "vitest";
import { plaidErrorSummary, redactSecrets } from "../redact";

describe("redactSecrets", () => {
  it("removes Plaid tokens wherever they appear", () => {
    const out = JSON.stringify(
      redactSecrets({
        access_token: "access-sandbox-8ab976e6-64bc-4b38-98f7-731e7a349970",
        nested: { msg: "failed for public-production-b0e2c4ee-a763-4df5-bfe9-46a46bce993d today" },
        list: ["link-sandbox-af1a0311-da53-4636-b754-dd15cc058176"],
      })
    );
    expect(out).not.toMatch(/access-|public-|link-sandbox/);
    expect(out).toContain("[redacted]");
  });

  it("removes secret-looking fields by name", () => {
    const out = redactSecrets({ secret: "abc", account: "1111222233330000", routing: "011401533", note: "ok" }) as Record<
      string,
      unknown
    >;
    expect(out).toEqual({ secret: "[redacted]", account: "[redacted]", routing: "[redacted]", note: "ok" });
  });

  it("masks long digit runs that could be account numbers", () => {
    expect(redactSecrets("acct 1111222233330000 failed")).toBe("acct [redacted] failed");
    expect(redactSecrets("amount 12.99 on 2026-12-01")).toBe("amount 12.99 on 2026-12-01");
  });

  it("survives cycles and odd values", () => {
    const a: Record<string, unknown> = { n: 1, d: null, u: undefined };
    a.self = a;
    expect(() => redactSecrets(a)).not.toThrow();
  });
});

describe("plaidErrorSummary", () => {
  it("keeps only Plaid's error fields from an axios error, never the request body", () => {
    const axiosLike = {
      isAxiosError: true,
      message: "Request failed with status code 400",
      config: { data: '{"access_token":"access-sandbox-8ab976e6-64bc-4b38-98f7-731e7a349970"}' },
      response: {
        status: 400,
        data: {
          error_type: "ITEM_ERROR",
          error_code: "ITEM_LOGIN_REQUIRED",
          error_message: "the login details of this item have changed",
          request_id: "req-123",
        },
      },
    };
    const summary = plaidErrorSummary(axiosLike);
    expect(summary).toEqual({
      status: 400,
      type: "ITEM_ERROR",
      code: "ITEM_LOGIN_REQUIRED",
      message: "the login details of this item have changed",
      requestId: "req-123",
    });
    expect(JSON.stringify(summary)).not.toContain("access-");
  });

  it("reads the new SDK's PlaidError (statusCode + body)", () => {
    const sdkError = Object.assign(new Error("Status code: 400"), {
      statusCode: 400,
      body: {
        error_type: "TRANSACTIONS_ERROR",
        error_code: "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION",
        error_message: "data was updated during pagination",
        request_id: "req-456",
      },
    });
    expect(plaidErrorSummary(sdkError)).toEqual({
      status: 400,
      type: "TRANSACTIONS_ERROR",
      code: "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION",
      message: "data was updated during pagination",
      requestId: "req-456",
    });
  });

  it("handles non-Plaid errors", () => {
    expect(plaidErrorSummary(new Error("socket hang up"))).toEqual({
      status: null,
      type: null,
      code: null,
      message: "socket hang up",
      requestId: null,
    });
  });
});
