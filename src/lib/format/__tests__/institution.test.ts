import { describe, expect, it } from "vitest";
import { shortInstitution } from "../institution";

describe("shortInstitution", () => {
  it("uses the short names people say for long institution names (Activity rows: 'Amex Gold 1004')", () => {
    expect(shortInstitution("American Express")).toBe("Amex");
    expect(shortInstitution("Bank of America")).toBe("BofA");
    expect(shortInstitution("Chase")).toBe("Chase");
    expect(shortInstitution("Fidelity Investments")).toBe("Fidelity Investments");
  });
});
