import { afterEach, describe, expect, it } from "vitest";
import { decryptSecretWithRotation, encryptSecret } from "./secretBox";

const env = { ...process.env };

describe("token key rotation", () => {
  afterEach(() => {
    process.env = { ...env };
  });

  it("reads tokens saved under AUTH_SECRET after a dedicated key is set, and marks them for re-encryption", () => {
    process.env.AUTH_SECRET = "auth-secret-for-tests";
    delete process.env.JIRA_TOKEN_ENCRYPTION_KEY;
    const old = encryptSecret("jira-token");
    process.env.JIRA_TOKEN_ENCRYPTION_KEY = "dedicated-key-for-tests";
    expect(decryptSecretWithRotation(old)).toEqual({ text: "jira-token", stale: true });
    expect(decryptSecretWithRotation(encryptSecret("jira-token"))).toEqual({ text: "jira-token", stale: false });
  });

  it("reads tokens saved under the previous key during a rotation", () => {
    process.env.AUTH_SECRET = "auth-secret-for-tests";
    process.env.JIRA_TOKEN_ENCRYPTION_KEY = "key-one";
    const old = encryptSecret("jira-token");
    process.env.JIRA_TOKEN_ENCRYPTION_KEY = "key-two";
    process.env.JIRA_TOKEN_ENCRYPTION_KEY_PREVIOUS = "key-one";
    expect(decryptSecretWithRotation(old).stale).toBe(true);
  });

  it("fails when no configured key matches", () => {
    process.env.AUTH_SECRET = "a";
    process.env.JIRA_TOKEN_ENCRYPTION_KEY = "b";
    const value = encryptSecret("x");
    process.env.JIRA_TOKEN_ENCRYPTION_KEY = "c";
    process.env.AUTH_SECRET = "d";
    expect(() => decryptSecretWithRotation(value)).toThrow();
  });
});
