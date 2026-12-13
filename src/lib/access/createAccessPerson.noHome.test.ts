import { beforeEach, describe, expect, it, vi } from "vitest";

const requireJiraApiCredentials = vi.fn();
const searchJiraUsers = vi.fn();
const upsertJiraAccount = vi.fn();
const createMappedResource = vi.fn();
const invalidateAccessRegistryCache = vi.fn();

vi.mock("@/lib/authz/sessionJiraCredentials", () => ({
  requireJiraApiCredentials: (...args: unknown[]) => requireJiraApiCredentials(...args),
}));

vi.mock("@/lib/integrations/jira/userSearch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/integrations/jira/userSearch")>()),
  searchJiraUsers: (...args: unknown[]) => searchJiraUsers(...args),
}));

vi.mock("@/lib/authz/jiraAccountsStore", () => ({
  upsertJiraAccount: (...args: unknown[]) => upsertJiraAccount(...args),
}));

vi.mock("@/lib/integrations/jira/createMappedResource", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/integrations/jira/createMappedResource")>()),
  createMappedResource: (...args: unknown[]) => createMappedResource(...args),
}));

vi.mock("./registry", () => ({
  invalidateAccessRegistryCache: () => invalidateAccessRegistryCache(),
}));

const setPersonHomeSquad = vi.fn();

vi.mock("@/lib/planner/setPersonHomeSquad", () => ({
  setPersonHomeSquad: (...args: unknown[]) => setPersonHomeSquad(...args),
}));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      update: vi.fn(),
      create: vi.fn(),
      delete: vi.fn(),
    },
    squadAccount: {
      deleteMany: vi.fn(),
      createMany: vi.fn(),
      updateMany: vi.fn(),
    },
    personHome: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      update: vi.fn(),
    },
    personBorrow: {
      deleteMany: vi.fn(),
      upsert: vi.fn(),
    },
    resource: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    jiraAssigneeMap: {
      upsert: vi.fn(),
      updateMany: vi.fn(),
    },
    jiraAccount: {
      findUnique: vi.fn(),
      create: vi.fn(),
      delete: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

import { prisma } from "@/lib/db/prisma";
import { createOrUpdateAccessPerson } from "./createAccessPerson";

describe("createOrUpdateAccessPerson noHome", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireJiraApiCredentials.mockResolvedValue({ email: "bot@example.com", token: "t", siteUrl: "https://x.atlassian.net" });
    searchJiraUsers.mockResolvedValue([{ accountId: "acct-1", displayName: "Float Dev" }]);
    upsertJiraAccount.mockResolvedValue(undefined);
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.user.upsert).mockResolvedValue({} as never);
    vi.mocked(prisma.user.update).mockResolvedValue({} as never);
    vi.mocked(prisma.squadAccount.deleteMany).mockResolvedValue({ count: 0 });
    vi.mocked(prisma.personHome.upsert).mockResolvedValue({} as never);
    setPersonHomeSquad.mockResolvedValue({ homeSquadId: null, resource: null });
  });

  it("stores User.noHome and PersonHome with null squad", async () => {
    const result = await createOrUpdateAccessPerson({
      email: "float@example.com",
      jiraDisplayName: "Float Dev",
      title: "Backend",
      noHome: true,
      credentialSquadId: "south",
    });

    expect(result).toMatchObject({
      email: "float@example.com",
      accountId: "acct-1",
      displayName: "Float Dev",
      homeSquadId: null,
      created: true,
      resource: null,
    });
    expect(prisma.user.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          email: "float@example.com",
          squadId: null,
          noHome: true,
          title: "Backend",
        }),
        update: expect.objectContaining({
          squadId: null,
          noHome: true,
        }),
      }),
    );
    expect(setPersonHomeSquad).toHaveBeenCalledWith({
      accountId: "acct-1",
      email: "float@example.com",
      squadId: null,
      resourceName: "Float Dev",
      mode: "clear",
      ensureResource: false,
    });
    expect(createMappedResource).not.toHaveBeenCalled();
  });

  it("still requires follow-up squads for SEM and does not set noHome", async () => {
    await expect(
      createOrUpdateAccessPerson({
        email: "sem@example.com",
        jiraDisplayName: "Sem Lead",
        title: "Senior Engineering Manager",
        noHome: true,
        credentialSquadId: "south",
      }),
    ).rejects.toMatchObject({ message: expect.stringContaining("follow-up") });

    searchJiraUsers.mockResolvedValue([{ accountId: "acct-sem", displayName: "Sem Lead" }]);
    const result = await createOrUpdateAccessPerson({
      email: "sem@example.com",
      jiraDisplayName: "Sem Lead",
      title: "Senior Engineering Manager",
      followSquadIds: ["south"],
      credentialSquadId: "south",
    });

    expect(result.homeSquadId).toBeNull();
    expect(prisma.user.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          squadId: null,
          noHome: false,
          title: "Senior Engineering Manager",
        }),
      }),
    );
    expect(prisma.personHome.upsert).not.toHaveBeenCalled();
    expect(prisma.squadAccount.createMany).toHaveBeenCalledWith({
      data: [{ email: "sem@example.com", role: "em", squadId: "south" }],
      skipDuplicates: true,
    });
  });
});
