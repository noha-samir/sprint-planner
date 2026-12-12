import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/authz/jiraAccountsStore", () => ({
  upsertJiraAccount: vi.fn(async () => undefined),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    personHome: { findMany: vi.fn() },
    jiraAccount: { findMany: vi.fn() },
    resource: { findMany: vi.fn() },
    user: { findUnique: vi.fn(), create: vi.fn() },
  },
}));

import { upsertJiraAccount } from "@/lib/authz/jiraAccountsStore";
import { prisma } from "@/lib/db/prisma";
import { ensureRosterAccessProfiles } from "./ensureRosterAccessProfiles";

describe("ensureRosterAccessProfiles", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.personHome.findMany).mockResolvedValue([
      {
        jiraAccountId: "acct-marina",
        squadId: "ventures",
        resourceName: "Marina Ihab",
      },
    ] as never);
    vi.mocked(prisma.jiraAccount.findMany).mockResolvedValue([]);
    vi.mocked(prisma.resource.findMany).mockResolvedValue([
      { squadId: "ventures", name: "Marina Ihab", type: "BE" },
    ] as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.user.create).mockResolvedValue({} as never);
  });

  it("creates an Access profile with a stand-in email for a roster person", async () => {
    const result = await ensureRosterAccessProfiles();

    expect(result.created).toBe(1);
    expect(upsertJiraAccount).toHaveBeenCalled();
    expect(prisma.user.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        role: "editor",
        squadId: "ventures",
        title: "Backend",
        jiraDisplayName: "Marina Ihab",
        plannerAccess: false,
        noHome: false,
      }),
    });
  });
});
