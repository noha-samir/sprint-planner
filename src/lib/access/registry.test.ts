import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db/prisma";
import {
  ACCESS_REGISTRY_CACHE_MS,
  invalidateAccessRegistryCache,
  readAccessRegistry,
  setUserPlannerAccess,
  writeAccessRegistry,
} from "./registry";

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    squad: { findMany: vi.fn() },
    user: { findMany: vi.fn(), update: vi.fn() },
    squadAccount: { findMany: vi.fn() },
    $transaction: vi.fn(async () => undefined),
  },
}));

vi.mock("./ensureSquadLeadAccessProfile", () => ({
  ensureSquadLeadAccessProfiles: vi.fn(async () => ({ created: 0, homeAssigned: 0 })),
}));

vi.mock("./ensureRosterAccessProfiles", () => ({
  ensureRosterAccessProfiles: vi.fn(async () => ({ created: 0 })),
}));

vi.mock("@/lib/planner/setPersonHomeSquad", () => ({
  realignAccessUsersFromPersonHomes: vi.fn(async () => 0),
}));

const squadRow = { id: "north", name: "Alpha", emEmail: "em@x.co", pmEmails: [], hidden: false };
const userRow = (email: string) => ({ email, role: "super_admin", squadId: "north" });

const mockDb = (email: string) => {
  vi.mocked(prisma.squad.findMany).mockResolvedValue([squadRow] as never);
  vi.mocked(prisma.user.findMany).mockResolvedValue([userRow(email)] as never);
  vi.mocked(prisma.squadAccount.findMany).mockResolvedValue([] as never);
};

describe("readAccessRegistry cache", () => {
  beforeEach(() => invalidateAccessRegistryCache());

  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("loads from the database once for concurrent and repeated reads", async () => {
    mockDb("a@x.co");

    const [first, second] = await Promise.all([readAccessRegistry(), readAccessRegistry()]);
    await readAccessRegistry();

    expect(first.users[0].email).toBe("a@x.co");
    expect(second.users[0].email).toBe("a@x.co");
    expect(prisma.user.findMany).toHaveBeenCalledTimes(1);
  });

  it("returns copies so callers cannot corrupt the cache", async () => {
    mockDb("a@x.co");

    const first = await readAccessRegistry();
    first.users.push({ email: "intruder@x.co", role: "reviewer", squadId: "north" });

    expect((await readAccessRegistry()).users).toHaveLength(1);
  });

  it("keeps a known capacity level and drops an unknown one", async () => {
    vi.mocked(prisma.squad.findMany).mockResolvedValue([squadRow] as never);
    vi.mocked(prisma.user.findMany).mockResolvedValue([
      { ...userRow("a@x.co"), level: "staff" },
      { ...userRow("b@x.co"), level: "principal" },
    ] as never);
    vi.mocked(prisma.squadAccount.findMany).mockResolvedValue([] as never);

    const { users } = await readAccessRegistry();
    expect(users.map((user) => user.level)).toEqual(["staff", null]);
  });

  it("reloads after the cache window", async () => {
    vi.useFakeTimers();
    mockDb("a@x.co");
    await readAccessRegistry();

    mockDb("b@x.co");
    vi.advanceTimersByTime(ACCESS_REGISTRY_CACHE_MS + 1);

    expect((await readAccessRegistry()).users[0].email).toBe("b@x.co");
  });

  it("reloads right after writeAccessRegistry", async () => {
    mockDb("a@x.co");
    const registry = await readAccessRegistry();

    mockDb("b@x.co");
    await writeAccessRegistry(registry);

    expect((await readAccessRegistry()).users[0].email).toBe("b@x.co");
  });

  describe("writeAccessRegistry user rows", () => {
    const priorUser = (email: string, overrides: Record<string, unknown> = {}) => ({
      email,
      role: "reviewer",
      squadId: "north",
      title: "Backend",
      jiraDisplayName: null,
      plannerAccess: true,
      deletedAt: null,
      noHome: false,
      ...overrides,
    });

    const runWrite = async (
      priorUsers: unknown[],
      users: Parameters<typeof writeAccessRegistry>[0]["users"],
      priorSquads: unknown[] = [],
    ) => {
      const tx = {
        squad: { findMany: vi.fn().mockResolvedValue(priorSquads), update: vi.fn(), createMany: vi.fn(), deleteMany: vi.fn() },
        user: {
          findMany: vi.fn().mockResolvedValue(priorUsers),
          update: vi.fn(),
          deleteMany: vi.fn(),
          updateMany: vi.fn(),
          createMany: vi.fn(),
        },
        squadAccount: { deleteMany: vi.fn(), createMany: vi.fn() },
      };
      vi.mocked(prisma.squad.findMany).mockResolvedValue([squadRow] as never);
      vi.mocked(prisma.user.findMany).mockResolvedValue([] as never);
      vi.mocked(prisma.squadAccount.findMany).mockResolvedValue([] as never);
      vi.mocked(prisma.$transaction).mockImplementationOnce(async (run: unknown) =>
        (run as (value: typeof tx) => Promise<void>)(tx),
      );
      await writeAccessRegistry({
        squads: [{ id: "north", name: "Alpha", emEmail: "em@x.co", pmEmails: [] }],
        users,
        squadAccounts: [],
      });
      return tx;
    };

    it("writes squads only when they are new or changed", async () => {
      const admin = { email: "admin@x.co", role: "super_admin" as const, squadId: null, plannerAccess: true };
      const same = { id: "north", name: "Alpha", emEmail: "em@x.co", pmEmails: [], hidden: false };
      const unchanged = await runWrite([priorUser("admin@x.co", { role: "super_admin", squadId: null })], [admin], [same]);
      expect(unchanged.squad.update).not.toHaveBeenCalled();
      expect(unchanged.squad.createMany).not.toHaveBeenCalled();
      const renamed = await runWrite([priorUser("admin@x.co", { role: "super_admin", squadId: null })], [admin], [
        { ...same, name: "Old name" },
      ]);
      expect(renamed.squad.update).toHaveBeenCalledTimes(1);
      const created = await runWrite([priorUser("admin@x.co", { role: "super_admin", squadId: null })], [admin], []);
      expect(created.squad.createMany).toHaveBeenCalledTimes(1);
    });

    it("updates existing users in place without touching jira identity or sync fields", async () => {
      const tx = await runWrite(
        [priorUser("admin@x.co", { role: "super_admin", squadId: null, title: null }), priorUser("a@x.co")],
        [
          { email: "admin@x.co", role: "super_admin", squadId: null, plannerAccess: true },
          {
            email: "a@x.co",
            role: "reviewer",
            squadId: "north",
            title: "Backend",
            plannerAccess: false,
            jiraSyncedAt: null,
            jiraSyncError: "stale",
          },
        ],
      );

      expect(tx.user.update).toHaveBeenCalledTimes(1);
      const call = tx.user.update.mock.calls[0][0];
      expect(call.where).toEqual({ email: "a@x.co" });
      expect(call.data).toMatchObject({ plannerAccess: false, role: "reviewer", squadId: "north" });
      expect(call.data).not.toHaveProperty("jiraAccountId");
      expect(call.data).not.toHaveProperty("jiraSyncedAt");
      expect(call.data).not.toHaveProperty("jiraSyncError");
      expect(tx.user.createMany).not.toHaveBeenCalled();
      expect(tx.user.deleteMany).not.toHaveBeenCalled();
    });

    it("creates new users and soft-deletes only users removed from the registry", async () => {
      const tx = await runWrite(
        [priorUser("admin@x.co", { role: "super_admin", squadId: null, title: null }), priorUser("gone@x.co")],
        [
          { email: "admin@x.co", role: "super_admin", squadId: null, plannerAccess: true },
          { email: "new@x.co", role: "editor", squadId: "north", plannerAccess: true },
        ],
      );

      expect(tx.user.createMany).toHaveBeenCalledWith({
        data: [expect.objectContaining({ email: "new@x.co", role: "editor", squadId: "north" })],
      });
      expect(tx.user.updateMany).toHaveBeenCalledWith({
        where: { email: { in: ["gone@x.co"] }, deletedAt: null },
        data: { deletedAt: expect.any(Date), plannerAccess: false },
      });
      expect(tx.user.deleteMany).not.toHaveBeenCalled();
      expect(tx.user.update).not.toHaveBeenCalled();
    });

    it("keeps a stored display name and removal date when the payload omits them", async () => {
      const deletedAt = new Date("2026-12-01T00:00:00.000Z");
      const tx = await runWrite(
        [
          priorUser("admin@x.co", { role: "super_admin", squadId: null, title: null }),
          priorUser("a@x.co", { jiraDisplayName: "Ada", deletedAt, plannerAccess: false }),
        ],
        [
          { email: "admin@x.co", role: "super_admin", squadId: null, plannerAccess: true },
          { email: "a@x.co", role: "reviewer", squadId: "north", title: "Backend", plannerAccess: false },
        ],
      );

      expect(tx.user.update).not.toHaveBeenCalled();
      expect(tx.user.updateMany).not.toHaveBeenCalled();
      expect(tx.user.deleteMany).not.toHaveBeenCalled();
    });
  });

  it("turns planner access on or off without writing the jira sync flag", async () => {
    vi.mocked(prisma.user.update).mockResolvedValue({} as never);

    await setUserPlannerAccess("A@x.co", false);

    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { email: "a@x.co" },
      data: { plannerAccess: false },
    });
  });

  it("does not cache a failed load", async () => {
    vi.mocked(prisma.squad.findMany).mockRejectedValueOnce(new Error("P2024 pool timeout"));
    vi.mocked(prisma.user.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.squadAccount.findMany).mockResolvedValue([] as never);

    await expect(readAccessRegistry()).rejects.toThrow("P2024");

    mockDb("a@x.co");
    expect((await readAccessRegistry()).users[0].email).toBe("a@x.co");
  });
});
