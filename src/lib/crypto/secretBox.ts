import "server-only";

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";

/** NextAuth / session signing secret — always AUTH_SECRET. */
export const resolveAuthCryptoSecret = (): string => {
  const fromEnv = process.env.AUTH_SECRET?.trim();
  if (!fromEnv) {
    throw new Error("AUTH_SECRET is required to encrypt sensitive data");
  }
  return fromEnv;
};

/** Prefer dedicated key for Jira API tokens; fall back to AUTH_SECRET. */
const resolveTokenSecret = (): string => {
  const tokenKey = process.env.JIRA_TOKEN_ENCRYPTION_KEY?.trim();
  if (tokenKey) return tokenKey;
  return resolveAuthCryptoSecret();
};

/**
 * Keys that may have encrypted a stored token, newest first: the current token key, the previous
 * one (`JIRA_TOKEN_ENCRYPTION_KEY_PREVIOUS`, during a rotation), then AUTH_SECRET (tokens saved
 * before a dedicated key was set). Duplicates removed.
 */
const decryptionSecrets = (): string[] => {
  const candidates = [
    process.env.JIRA_TOKEN_ENCRYPTION_KEY?.trim(),
    process.env.JIRA_TOKEN_ENCRYPTION_KEY_PREVIOUS?.trim(),
    process.env.AUTH_SECRET?.trim(),
  ].filter((value): value is string => Boolean(value));
  return [...new Set(candidates)];
};

const keyFromSecret = (secret: string): Buffer => createHash("sha256").update(secret).digest();

/**
 * Encrypt a UTF-8 string with JIRA_TOKEN_ENCRYPTION_KEY or AUTH_SECRET (AES-256-GCM).
 * Returns `iv:tag:cipher` hex.
 */
export const encryptSecret = (plainText: string): string => {
  const key = keyFromSecret(resolveTokenSecret());
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
};

const decryptWith = (secret: string, ivHex: string, tagHex: string, dataHex: string): string => {
  const decipher = createDecipheriv("aes-256-gcm", keyFromSecret(secret), Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  return Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]).toString("utf8");
};

/**
 * Decrypt a value produced by encryptSecret, trying the current key and then older ones.
 * @returns The text, and `stale` when an older key was used (the caller should re-encrypt and save).
 */
export const decryptSecretWithRotation = (payload: string): { text: string; stale: boolean } => {
  const [ivHex, tagHex, dataHex] = payload.split(":");
  if (!ivHex || !tagHex || !dataHex) {
    throw new Error("Invalid encrypted payload");
  }
  const current = resolveTokenSecret();
  const secrets = decryptionSecrets();
  for (const secret of secrets) {
    try {
      return { text: decryptWith(secret, ivHex, tagHex, dataHex), stale: secret !== current };
    } catch {
      // Wrong key (GCM auth failed): try the next one.
    }
  }
  throw new Error("Could not decrypt with any configured key");
};

/**
 * Decrypt a value produced by encryptSecret (any configured key).
 */
export const decryptSecret = (payload: string): string => decryptSecretWithRotation(payload).text;
