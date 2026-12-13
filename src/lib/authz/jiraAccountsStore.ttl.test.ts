import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  findUnique: vi.fn(),
  update: vi.fn(async () => ({})),
  updateMany: vi.fn(async () => ({ count: 1 })),
}));

vi.mock("@/lib/db/prisma", () => ({ prisma: { jiraAccount: db } }));

import { encryptSecret } from "@/lib/crypto/secretBox";
import { getJiraApiToken, JIRA_TOKEN_TTL_MS } from "./jiraAccountsStore";

describe("getJiraApiToken expiry", () => {
  beforeEach(() => {
    process.env.AUTH_SECRET = "auth-secret-for-tests";
    delete process.env.JIRA_TOKEN_ENCRYPTION_KEY;
    vi.clearAllMocks();
  });

  it("returns a recently used token without writing", async () => {
    db.findUnique.mockResolvedValue({ apiTokenEnc: encryptSecret("tok"), updatedAt: new Date() });
    expect(await getJiraApiToken("a@example.com")).toBe("tok");
    expect(db.update).not.toHaveBeenCalled();
  });

  it("clears and hides a token unused past the lifetime", async () => {
    db.findUnique.mockResolvedValue({
      apiTokenEnc: encryptSecret("tok"),
      updatedAt: new Date(Date.now() - JIRA_TOKEN_TTL_MS - 1000),
    });
    expect(await getJiraApiToken("a@example.com")).toBeNull();
    expect(db.updateMany).toHaveBeenCalledWith({ where: { email: "a@example.com" }, data: { apiTokenEnc: null } });
  });

  it("records use at most once a day", async () => {
    db.findUnique.mockResolvedValue({
      apiTokenEnc: encryptSecret("tok"),
      updatedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
    });
    expect(await getJiraApiToken("a@example.com")).toBe("tok");
    expect(db.update).toHaveBeenCalledTimes(1);
  });
});
