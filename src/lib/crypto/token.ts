import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// Plaid access tokens at rest. Layout: version (1) | IV (12) | auth tag (16) | ciphertext.
// The Item id is authenticated data, so a ciphertext only decrypts on the row it was made for.

const VERSION = 1;
const IV_BYTES = 12;
const TAG_BYTES = 16;

function assertKey(key: Buffer) {
  if (key.length !== 32) throw new Error("Token encryption key must be 32 bytes.");
}

export function encryptToken(plaintext: string, key: Buffer, plaidItemId: string): Buffer {
  assertKey(key);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(plaidItemId, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), ciphertext]);
}

export function decryptToken(sealed: Buffer, key: Buffer, plaidItemId: string): string {
  assertKey(key);
  if (sealed.length < 1 + IV_BYTES + TAG_BYTES + 1) throw new Error("Encrypted token is too short.");
  if (sealed[0] !== VERSION) throw new Error(`Unknown encrypted token version ${sealed[0]}.`);
  const iv = sealed.subarray(1, 1 + IV_BYTES);
  const tag = sealed.subarray(1 + IV_BYTES, 1 + IV_BYTES + TAG_BYTES);
  const ciphertext = sealed.subarray(1 + IV_BYTES + TAG_BYTES);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(Buffer.from(plaidItemId, "utf8"));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

/** PostgREST sends and returns bytea as a "\x…" hex string. */
export function toPgBytea(value: Buffer): string {
  return `\\x${value.toString("hex")}`;
}

export function fromPgBytea(value: string): Buffer {
  if (!/^\\x([0-9a-fA-F]{2})*$/.test(value)) throw new Error("Expected a hex bytea value.");
  return Buffer.from(value.slice(2), "hex");
}
