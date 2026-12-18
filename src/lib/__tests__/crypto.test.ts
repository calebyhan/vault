import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptToken, encryptToken, fromPgBytea, toPgBytea } from "../crypto/token";

const key = randomBytes(32);
const TOKEN = "access-sandbox-8ab976e6-64bc-4b38-98f7-731e7a349970";
const ITEM = "item-sandbox-1";

describe("access token encryption (AES-256-GCM)", () => {
  it("round-trips", () => {
    expect(decryptToken(encryptToken(TOKEN, key, ITEM), key, ITEM)).toBe(TOKEN);
  });

  it("never stores the token in the clear", () => {
    expect(encryptToken(TOKEN, key, ITEM).toString("latin1")).not.toContain("access-sandbox");
  });

  it("uses a fresh IV every time", () => {
    expect(encryptToken(TOKEN, key, ITEM).equals(encryptToken(TOKEN, key, ITEM))).toBe(false);
  });

  it("detects tampering", () => {
    const sealed = encryptToken(TOKEN, key, ITEM);
    sealed[sealed.length - 1] ^= 0x01;
    expect(() => decryptToken(sealed, key, ITEM)).toThrow();
  });

  it("fails with the wrong key", () => {
    expect(() => decryptToken(encryptToken(TOKEN, key, ITEM), randomBytes(32), ITEM)).toThrow();
  });

  it("is bound to its Item, so a token copied onto another row won't decrypt", () => {
    expect(() => decryptToken(encryptToken(TOKEN, key, ITEM), key, "item-other")).toThrow();
  });

  it("rejects an unknown format version and short input", () => {
    const sealed = encryptToken(TOKEN, key, ITEM);
    sealed[0] = 9;
    expect(() => decryptToken(sealed, key, ITEM)).toThrow(/version/);
    expect(() => decryptToken(Buffer.alloc(10), key, ITEM)).toThrow();
  });

  it("refuses keys that aren't 32 bytes", () => {
    expect(() => encryptToken(TOKEN, randomBytes(16), ITEM)).toThrow(/32 bytes/);
  });
});

describe("bytea transport", () => {
  it("round-trips through PostgREST's hex format", () => {
    const sealed = encryptToken(TOKEN, key, ITEM);
    const wire = toPgBytea(sealed);
    expect(wire).toMatch(/^\\x[0-9a-f]+$/);
    expect(fromPgBytea(wire).equals(sealed)).toBe(true);
  });

  it("rejects anything that isn't hex bytea", () => {
    expect(() => fromPgBytea("not-bytea")).toThrow();
  });
});
