import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    jiraAccount: {
      findUnique: vi.fn(),
    },
    personHome: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import { prisma } from "@/lib/db/prisma";
import { ensureSquadLeadAccessProfiles } from "./ensureSquadLeadAccessProfile";

describe("ensureSquadLeadAccessProfiles", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.user.create).mockResolvedValue({} as never);
    vi.mocked(prisma.user.update).mockResolvedValue({} as never);
    vi.mocked(prisma.jiraAccount.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.personHome.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.personHome.create).mockResolvedValue({} as never);
  });

  it("creates an Access EM profile when emEmail has no User", async () => {
    const result = await ensureSquadLeadAccessProfiles([
      { id: "ventures", emEmail: "em@example.com", pmEmails: [] },
    ]);

    expect(result).toEqual({ created: 1, homeAssigned: 1 });
    expect(prisma.user.create).toHaveBeenCalledWith({
      data: {
        email: "em@example.com",
        role: "em",
        squadId: "ventures",
        jiraAccountId: null,
        title: "Engineering Manager",
        plannerAccess: false,
        noHome: false,
      },
    });
  });

  it("assigns home when the User exists with null squadId", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      email: "em@example.com",
      squadId: null,
      title: "Engineering Manager",
      role: "em",
      noHome: false,
    } as never);

    const result = await ensureSquadLeadAccessProfiles([
      { id: "ventures", emEmail: "em@example.com", pmEmails: [] },
    ]);

    expect(result.homeAssigned).toBe(1);
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { email: "em@example.com" },
      data: expect.objectContaining({ squadId: "ventures", noHome: false }),
    });
  });

  it("does not steal an existing different home", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      email: "em@example.com",
      squadId: "ship",
      title: "Engineering Manager",
      role: "em",
      noHome: false,
    } as never);

    const result = await ensureSquadLeadAccessProfiles([
      { id: "ventures", emEmail: "em@example.com", pmEmails: [] },
    ]);

    expect(result).toEqual({ created: 0, homeAssigned: 0 });
    expect(prisma.user.create).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it("creates PersonHome when a Jira link exists and home is missing", async () => {
    vi.mocked(prisma.jiraAccount.findUnique).mockResolvedValue({ accountId: "acct-em" } as never);

    await ensureSquadLeadAccessProfiles([{ id: "ventures", emEmail: "em@example.com", pmEmails: [] }]);

    expect(prisma.personHome.create).toHaveBeenCalledWith({
      data: {
        jiraAccountId: "acct-em",
        squadId: "ventures",
        resourceName: "em",
      },
    });
  });
});
