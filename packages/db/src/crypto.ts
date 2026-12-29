import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Encrypts Plaid access tokens at rest (AES-256-GCM). The key is 32 bytes,
 * base64, from env (PLAID_TOKEN_KEY); the caller passes it in. Stored as
 * "v1.<iv>.<tag>.<ciphertext>", each part base64url. A wrong key or any change
 * to the stored value fails to decrypt instead of returning garbage.
 */

const VERSION = "v1";

function keyFrom(base64Key: string): Buffer {
  const key = Buffer.from(base64Key, "base64");
  if (key.length !== 32) {
    throw new Error("PLAID_TOKEN_KEY must be 32 bytes, base64 (openssl rand -base64 32)");
  }
  return key;
}

export function encryptToken(plaintext: string, base64Key: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(base64Key), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return [VERSION, iv, cipher.getAuthTag(), ciphertext].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}

export function decryptToken(stored: string, base64Key: string): string {
  const [version, iv, tag, ciphertext, ...rest] = stored.split(".");
  if (version !== VERSION || !iv || !tag || ciphertext === undefined || rest.length > 0) {
    throw new Error("decryptToken: not an encrypted token");
  }
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(base64Key), Buffer.from(iv, "base64url"), {
    authTagLength: 16,
  });
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  try {
    return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    throw new Error("decryptToken: wrong key or tampered value");
  }
}
