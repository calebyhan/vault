import { describe, expect, it } from "vitest";
import {
  AI_CATEGORIES,
  buildCategorizationBatch,
  categorizationMessages,
  categorizationSchema,
  parseCategorization,
  type PendingMerchant,
} from "@/lib/ai/categorize";

const m = (merchantKey: string, bankCategory: string | null = "GENERAL_MERCHANDISE", transactions = 1): PendingMerchant => ({ merchantKey, bankCategory, transactions });

describe("buildCategorizationBatch", () => {
  it("takes up to 50 merchants, never a person-to-person payment, each once", () => {
    const pending = [m("venmo a smith"), m("corner bodega"), m("corner bodega"), m("zelle to j doe"), m("cash app b jones"), m("paypal c lee"), m("tiny print shop")];
    expect(buildCategorizationBatch(pending).map((p) => p.merchantKey)).toEqual(["corner bodega", "tiny print shop"]);
    const many = Array.from({ length: 80 }, (_, i) => m(`shop ${i}`));
    expect(buildCategorizationBatch(many)).toHaveLength(50);
  });
});

describe("AI_CATEGORIES", () => {
  it("are PFC primaries, never income or transfers (those decide what counts as spending)", () => {
    expect(AI_CATEGORIES).toContain("FOOD_AND_DRINK");
    expect(AI_CATEGORIES).toContain("GENERAL_MERCHANDISE");
    for (const c of ["INCOME", "TRANSFER_IN", "TRANSFER_OUT", "LOAN_PAYMENTS"]) expect(AI_CATEGORIES).not.toContain(c);
  });
});

describe("categorizationMessages", () => {
  const [system, user] = categorizationMessages([m("corner bodega", "GENERAL_MERCHANDISE", 3), m("kroger fuel", null)]);

  it("carries v1's rules over to PFC categories", () => {
    expect(system.content).toMatch(/fuel.*TRANSPORTATION/i);
    expect(system.content).toMatch(/delivery.*FOOD_AND_DRINK/i);
    expect(system.content).toMatch(/Amazon.*GENERAL_MERCHANDISE/);
  });

  it("sends merchant names and the bank's guess only", () => {
    expect(JSON.parse(user.content.slice(user.content.indexOf("[")))).toEqual([
      { merchant: "corner bodega", bankGuess: "GENERAL_MERCHANDISE" },
      { merchant: "kroger fuel", bankGuess: null },
    ]);
  });
});

describe("categorizationSchema", () => {
  it("asks for exactly one allowed category per merchant (Groq's strict mode decodes to it)", () => {
    expect(categorizationSchema([m("corner bodega"), m("kroger fuel")])).toEqual({
      type: "json_schema",
      json_schema: {
        name: "merchant_categories",
        strict: true,
        schema: {
          type: "object",
          properties: { "corner bodega": { type: "string", enum: AI_CATEGORIES }, "kroger fuel": { type: "string", enum: AI_CATEGORIES } },
          required: ["corner bodega", "kroger fuel"],
          additionalProperties: false,
        },
      },
    });
  });
});

describe("parseCategorization", () => {
  const batch = [m("corner bodega"), m("kroger fuel"), m("tiny print shop")];

  it("keeps allowed answers for merchants it asked about", () => {
    const text = JSON.stringify({ "corner bodega": "FOOD_AND_DRINK", "kroger fuel": "TRANSPORTATION", "tiny print shop": "INCOME", extra: "TRAVEL" });
    expect(parseCategorization(text, batch)).toEqual(
      new Map([
        ["corner bodega", "FOOD_AND_DRINK"],
        ["kroger fuel", "TRANSPORTATION"],
      ])
    );
  });

  it("reads a JSON object wrapped in prose or a code fence", () => {
    expect(parseCategorization('```json\n{"corner bodega": "FOOD_AND_DRINK"}\n```', batch).get("corner bodega")).toBe("FOOD_AND_DRINK");
  });

  it("throws on an answer that isn't a JSON object", () => {
    expect(() => parseCategorization("I think it's food.", batch)).toThrow(/not a JSON object/);
    expect(() => parseCategorization("[1, 2]", batch)).toThrow(/not a JSON object/);
  });
});
