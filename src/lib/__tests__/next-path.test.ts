import { describe, expect, it } from "vitest";
import { DEFAULT_NEXT_PATH, sanitizeNextPath } from "../auth/next-path";

describe("sanitizeNextPath", () => {
  it("defaults to /home", () => {
    expect(DEFAULT_NEXT_PATH).toBe("/home");
    expect(sanitizeNextPath(null)).toBe("/home");
    expect(sanitizeNextPath("")).toBe("/home");
  });

  it("keeps same-origin paths with their query", () => {
    expect(sanitizeNextPath("/activity?cat=FOOD_AND_DRINK")).toBe("/activity?cat=FOOD_AND_DRINK");
  });

  it.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "home",
  ])("rejects %s", (raw) => {
    expect(sanitizeNextPath(raw)).toBe("/home");
  });
});
