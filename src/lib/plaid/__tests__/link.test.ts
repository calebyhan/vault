import { describe, expect, it } from "vitest";
import { linkTokenRequest, productsForKind } from "../link";

const base = { userId: "user-1", webhookUrl: "https://vault.example.test/api/plaid/webhook" };

describe("linkTokenRequest", () => {
  it("asks a bank or card for 730 days of transactions, with liabilities only if supported", () => {
    const req = linkTokenRequest({ ...base, mode: "new", kind: "banking" });
    expect(req).toMatchObject({
      client_name: "Vault",
      language: "en",
      country_codes: ["US"],
      user: { client_user_id: "user-1" },
      webhook: base.webhookUrl,
      products: ["transactions"],
      required_if_supported_products: ["liabilities"],
      transactions: { days_requested: 730 },
    });
    expect(req).not.toHaveProperty("access_token");
  });

  it("asks a brokerage for investments only", () => {
    const req = linkTokenRequest({ ...base, mode: "new", kind: "investments" });
    expect(req.products).toEqual(["investments"]);
    expect(req).not.toHaveProperty("required_if_supported_products");
    expect(req).not.toHaveProperty("transactions");
  });

  it("opens update mode with the access token and no products, so it never creates an Item", () => {
    const req = linkTokenRequest({ ...base, mode: "update", accessToken: "access-sandbox-x" });
    expect(req.access_token).toBe("access-sandbox-x");
    expect(req).not.toHaveProperty("products");
    expect(req).not.toHaveProperty("update");
  });

  it("turns on account selection for NEW_ACCOUNTS_AVAILABLE", () => {
    const req = linkTokenRequest({ ...base, mode: "update", accessToken: "access-sandbox-x", accountSelection: true });
    expect(req.update).toEqual({ account_selection_enabled: true });
  });
});

describe("productsForKind", () => {
  it("records what each kind of Item syncs", () => {
    expect(productsForKind("banking")).toEqual(["transactions", "liabilities"]);
    expect(productsForKind("investments")).toEqual(["investments"]);
  });
});
