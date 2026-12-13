import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/planner/sprintSettingsStore", () => ({
  squadSprintCapacityHours: vi.fn(async () => 72),
}));

vi.mock("@/lib/planner/boardVersion", () => ({ bumpBoardVersion: vi.fn(async () => null) }));

vi.mock("@/lib/db/prisma", () => {
  const prisma: Record<string, unknown> = {
    personHome: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      findMany: vi.fn(),
    },
    personBorrow: {
      deleteMany: vi.fn(),
      upsert: vi.fn(),
    },
    resource: {
      findFirst: vi.fn(),
      findMany: vi.fn(async () => []),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    jiraAssigneeMap: {
      upsert: vi.fn(),
      updateMany: vi.fn(),
    },
    jiraAccount: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    squad: {
      findMany: vi.fn(),
    },
    user: {
      findMany: vi.fn(),
      findUnique: vi.fn(async () => null),
      findFirst: vi.fn(async () => null),
      updateMany: vi.fn(),
    },
  };
  // The home move runs in one transaction; the fake runs it on the same mocks.
  prisma.$transaction = vi.fn(async (run: (tx: unknown) => Promise<unknown>) => run(prisma));
  return { prisma };
});

import { prisma } from "@/lib/db/prisma";
import { bumpBoardVersion } from "@/lib/planner/boardVersion";
import {
  mirrorAccessUserHome,
  realignAccessUsersFromPersonHomes,
  setPersonHomeSquad,
} from "./setPersonHomeSquad";

describe("setPersonHomeSquad", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.jiraAccount.findFirst).mockResolvedValue({ email: "ada@example.com" } as never);
    vi.mocked(prisma.user.updateMany).mockResolvedValue({ count: 1 });
    vi.mocked(prisma.personHome.upsert).mockResolvedValue({} as never);
    vi.mocked(prisma.personBorrow.deleteMany).mockResolvedValue({ count: 0 });
    vi.mocked(prisma.personBorrow.upsert).mockResolvedValue({} as never);
    vi.mocked(prisma.resource.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.resource.create).mockResolvedValue({} as never);
    vi.mocked(prisma.resource.updateMany).mockResolvedValue({ count: 0 });
    vi.mocked(prisma.jiraAssigneeMap.upsert).mockResolvedValue({} as never);
    vi.mocked(prisma.jiraAssigneeMap.updateMany).mockResolvedValue({ count: 0 });
  });

  it("clears PersonHome and mirrors Access noHome", async () => {
    const result = await setPersonHomeSquad({
      accountId: "acct-1",
      email: "ada@example.com",
      squadId: null,
      resourceName: "Ada",
      mode: "clear",
    });

    expect(result).toEqual({ homeSquadId: null, resource: null });
    expect(prisma.personHome.upsert).toHaveBeenCalledWith({
      where: { jiraAccountId: "acct-1" },
      create: { jiraAccountId: "acct-1", squadId: null, resourceName: "Ada" },
      update: { squadId: null, resourceName: "Ada" },
    });
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { email: "ada@example.com" },
      data: { squadId: null, noHome: true },
    });
  });

  it("assigns a home and creates the roster resource", async () => {
    vi.mocked(prisma.personHome.findUnique).mockResolvedValue(null);

    const result = await setPersonHomeSquad({
      accountId: "acct-1",
      email: "ada@example.com",
      squadId: "ship",
      resourceName: "Ada",
      mode: "assign",
      resourceType: "FE",
    });

    expect(result.homeSquadId).toBe("ship");
    expect(result.resource).toMatchObject({
      name: "Ada",
      type: "FE",
      ownershipMode: "fullyMine",
    });
    expect(prisma.personHome.upsert).toHaveBeenCalledWith({
      where: { jiraAccountId: "acct-1" },
      create: { jiraAccountId: "acct-1", squadId: "ship", resourceName: "Ada" },
      update: { squadId: "ship", resourceName: "Ada" },
    });
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { email: "ada@example.com" },
      data: { squadId: "ship", noHome: false },
    });
  });

  it("moves home and turns the old squad into a borrow", async () => {
    vi.mocked(prisma.personHome.findUnique).mockResolvedValue({
      jiraAccountId: "acct-1",
      squadId: "edge",
      resourceName: "Ada",
    } as never);

    const result = await setPersonHomeSquad({
      accountId: "acct-1",
      email: "ada@example.com",
      squadId: "ventures",
      resourceName: "Ada",
      mode: "move",
    });

    expect(result.homeSquadId).toBe("ventures");
    expect(prisma.personBorrow.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          homeAccountId_borrowingSquadId: {
            homeAccountId: "acct-1",
            borrowingSquadId: "edge",
          },
        },
      }),
    );
    expect(prisma.resource.updateMany).toHaveBeenCalledWith({
      where: { squadId: "edge", name: "Ada" },
      data: { ownershipMode: "shared", ourSquadHours: 0, capacityHours: 0 },
    });
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { email: "ada@example.com" },
      data: { squadId: "ventures", noHome: false },
    });
    expect(prisma.$transaction).toHaveBeenCalled();
    // Both boards changed on the server, so stale tabs on either squad must reload.
    expect(vi.mocked(bumpBoardVersion).mock.calls.map(([squad]) => squad)).toEqual(
      expect.arrayContaining(["edge", "ventures"]),
    );
  });
});

describe("mirrorAccessUserHome", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.user.updateMany).mockResolvedValue({ count: 1 });
  });

  it("copies PersonHome onto the Access user", async () => {
    vi.mocked(prisma.personHome.findUnique).mockResolvedValue({ squadId: "ventures" } as never);
    vi.mocked(prisma.jiraAccount.findFirst).mockResolvedValue({ email: "amira@example.com" } as never);

    await expect(mirrorAccessUserHome("acct-amira")).resolves.toBe("ventures");
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { email: "amira@example.com" },
      data: { squadId: "ventures", noHome: false, jiraAccountId: "acct-amira" },
    });
  });

  it("sets noHome when PersonHome has a null squad", async () => {
    vi.mocked(prisma.personHome.findUnique).mockResolvedValue({ squadId: null } as never);

    await expect(mirrorAccessUserHome("acct-1", "float@example.com")).resolves.toBeNull();
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { email: "float@example.com" },
      data: { squadId: null, noHome: true, jiraAccountId: "acct-1" },
    });
  });
});

describe("realignAccessUsersFromPersonHomes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("keeps or assigns sit squad for a squad-lead email without PersonHome", async () => {
    vi.mocked(prisma.jiraAccount.findMany).mockResolvedValue([
      { email: "em@example.com", accountId: "acct-em" },
    ] as never);
    vi.mocked(prisma.personHome.findMany).mockResolvedValue([]);
    vi.mocked(prisma.squad.findMany).mockResolvedValue([
      { id: "ventures", emEmail: "em@example.com", pmEmails: [] },
    ] as never);
    vi.mocked(prisma.user.findMany).mockResolvedValue([
      { email: "em@example.com", squadId: null },
    ] as never);
    vi.mocked(prisma.user.updateMany).mockResolvedValue({ count: 1 });

    await expect(realignAccessUsersFromPersonHomes(["em@example.com"])).resolves.toBe(1);
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { email: "em@example.com" },
      data: { squadId: "ventures", noHome: false },
    });
  });
});
