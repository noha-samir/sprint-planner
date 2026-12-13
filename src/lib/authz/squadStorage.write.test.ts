import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildResourceRow, buildTaskRows } from "./boardRows";

/** A fake interactive transaction: every model method is a mock with an empty default. */
const makeTx = () => {
  const model = () => ({
    findMany: vi.fn().mockResolvedValue([]),
    findUnique: vi.fn().mockResolvedValue(null),
    createMany: vi.fn().mockResolvedValue({ count: 0 }),
    deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    update: vi.fn().mockResolvedValue({}),
    upsert: vi.fn().mockResolvedValue({}),
  });
  return {
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn().mockResolvedValue(0),
    sprintConfig: model(),
    squadHoliday: model(),
    plannerMeta: model(),
    task: model(),
    resource: model(),
    jiraAssigneeMap: model(),
    taskEstimatedBaseline: model(),
    taskNeedRemark: model(),
    dashboardTaskOrder: model(),
    taskAssignee: model(),
    taskTag: model(),
    taskJiraLink: model(),
    taskJiraSubtask: model(),
    personHome: model(),
    personBorrow: model(),
    sprintSettings: model(),
    publicHoliday: model(),
  };
};

let tx = makeTx();

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    squad: { findUnique: vi.fn().mockResolvedValue({ id: "squad-a" }) },
    $transaction: (callback: (client: unknown) => Promise<unknown>) => callback(tx),
  },
}));

import { StalePlannerWriteError, writeSquadPlannerState } from "./squadStorage";

const BASE = "2026-12-10T10:00:00.000Z";

const taskPayload = (overrides: Record<string, unknown> = {}) => ({
  id: "t1",
  storyName: "Login",
  status: "TODO",
  feHours: 4,
  feDevs: ["Ann"],
  tags: ["web"],
  ...overrides,
});

const payload = (tasks: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}) => ({
  tasks,
  resources: [{ name: "Ann", type: "FE", capacityHours: 72, jiraAccountId: "acct-ann" }],
  config: { sprintStartDate: "2026-12-06", planningSunday: "2026-12-06", hoursPerDay: 8 },
  plannerMeta: { dashboardTaskOrder: tasks.map((task) => task.id) },
  ...extra,
});

/** Make the fake database hold exactly what `stored` would save. */
const seedStored = (stored: ReturnType<typeof payload>) => {
  const tasks = (stored.tasks as Array<Record<string, unknown>>).map((raw, index) => {
    const rows = buildTaskRows(raw, index, String(raw.id), undefined);
    return {
      ...rows.data,
      squadId: "squad-a",
      assignees: rows.children.assignees,
      tags: rows.children.tags.map((tag) => ({ tag })),
      jiraLink: rows.children.link ? { ...rows.children.link, subtasks: rows.children.subtasks } : null,
    };
  });
  const resources = stored.resources.map((raw, index) => ({
    ...buildResourceRow(raw as Record<string, unknown>, index, new Map()),
    userId: null,
  }));
  tx.task.findMany.mockResolvedValue(tasks);
  tx.resource.findMany.mockResolvedValue(resources);
  tx.dashboardTaskOrder.findMany.mockResolvedValue(
    ((stored.plannerMeta as { dashboardTaskOrder: string[] }).dashboardTaskOrder ?? []).map((taskId) => ({ taskId })),
  );
};

const writeCalls = () => ({
  taskCreates: tx.task.createMany.mock.calls.length,
  taskUpdates: tx.task.update.mock.calls.length,
  taskDeletes: tx.task.deleteMany.mock.calls.length,
  resourceCreates: tx.resource.createMany.mock.calls.length,
  resourceUpdates: tx.resource.update.mock.calls.length,
  resourceDeletes: tx.resource.deleteMany.mock.calls.length,
  childDeletes: tx.taskAssignee.deleteMany.mock.calls.length,
  childCreates: tx.taskAssignee.createMany.mock.calls.length + tx.taskTag.createMany.mock.calls.length,
  orderRewrites: tx.dashboardTaskOrder.deleteMany.mock.calls.length,
});

describe("writeSquadPlannerState", () => {
  beforeEach(() => {
    tx = makeTx();
    tx.$queryRaw.mockResolvedValue([{ updatedAt: new Date(BASE) }]);
    tx.sprintConfig.findUnique.mockResolvedValue({ updatedAt: new Date(BASE) });
  });

  it("refuses a save based on an older board version", async () => {
    tx.$queryRaw.mockResolvedValue([{ updatedAt: new Date("2026-12-10T11:00:00.000Z") }]);
    await expect(
      writeSquadPlannerState("squad-a", payload([taskPayload()]), { baseUpdatedAt: BASE }),
    ).rejects.toBeInstanceOf(StalePlannerWriteError);
  });

  it("runs the in-transaction work in the save's transaction, before the board rows", async () => {
    const board = payload([taskPayload()]);
    seedStored(board);
    const order: string[] = [];
    tx.sprintConfig.upsert.mockImplementation(async () => {
      order.push("board");
      return {};
    });
    await writeSquadPlannerState("squad-a", board, {
      baseUpdatedAt: BASE,
      inTransaction: async (client) => {
        expect(client).toBe(tx);
        order.push("extra");
      },
    });
    expect(order).toEqual(["extra", "board"]);
  });

  it("skips the in-transaction work when the board version is stale", async () => {
    tx.$queryRaw.mockResolvedValue([{ updatedAt: new Date("2026-12-10T11:00:00.000Z") }]);
    const extra = vi.fn();
    await expect(
      writeSquadPlannerState("squad-a", payload([taskPayload()]), { baseUpdatedAt: BASE, inTransaction: extra }),
    ).rejects.toBeInstanceOf(StalePlannerWriteError);
    expect(extra).not.toHaveBeenCalled();
  });

  it("writes no task, people or child rows when nothing changed", async () => {
    const board = payload([taskPayload()]);
    seedStored(board);
    await writeSquadPlannerState("squad-a", board, { baseUpdatedAt: BASE });
    expect(writeCalls()).toEqual({
      taskCreates: 0,
      taskUpdates: 0,
      taskDeletes: 0,
      resourceCreates: 0,
      resourceUpdates: 0,
      resourceDeletes: 0,
      childDeletes: 0,
      childCreates: 0,
      orderRewrites: 0,
    });
    // Links are refreshed by name in three set-based statements.
    // The per-squad save lock, then the three relinks by name.
    expect(tx.$executeRaw).toHaveBeenCalledTimes(4);
  });

  it("updates only the task whose fields changed, without touching its child rows", async () => {
    seedStored(payload([taskPayload(), taskPayload({ id: "t2", storyName: "Logout" })]));
    await writeSquadPlannerState(
      "squad-a",
      payload([taskPayload({ feHours: 6 }), taskPayload({ id: "t2", storyName: "Logout" })]),
      { baseUpdatedAt: BASE },
    );
    expect(tx.task.update).toHaveBeenCalledTimes(1);
    expect(tx.task.update.mock.calls[0][0]).toMatchObject({ where: { id: "t1" }, data: { feHours: 6 } });
    expect(writeCalls().childDeletes).toBe(0);
  });

  it("replaces child rows only for the task whose assignees changed", async () => {
    seedStored(payload([taskPayload(), taskPayload({ id: "t2" })]));
    await writeSquadPlannerState(
      "squad-a",
      payload([taskPayload({ feDevs: ["Ann", "Bea"] }), taskPayload({ id: "t2" })]),
      { baseUpdatedAt: BASE },
    );
    expect(tx.task.update).not.toHaveBeenCalled();
    expect(tx.taskAssignee.deleteMany).toHaveBeenCalledWith({ where: { taskId: { in: ["t1"] } } });
    expect(tx.taskAssignee.createMany).toHaveBeenCalledWith({
      data: [
        { taskId: "t1", role: "FE", resourceName: "Ann" },
        { taskId: "t1", role: "FE", resourceName: "Bea" },
      ],
    });
  });

  it("deletes removed tasks and creates new ones with their child rows", async () => {
    seedStored(payload([taskPayload(), taskPayload({ id: "t2" })]));
    await writeSquadPlannerState("squad-a", payload([taskPayload(), taskPayload({ id: "t3", storyName: "New" })]), {
      baseUpdatedAt: BASE,
    });
    expect(tx.task.deleteMany).toHaveBeenCalledWith({ where: { squadId: "squad-a", id: { in: ["t2"] } } });
    expect(tx.task.createMany.mock.calls[0][0].data).toEqual([
      expect.objectContaining({ id: "t3", storyName: "New", position: 1, squadId: "squad-a" }),
    ]);
    expect(tx.taskAssignee.createMany).toHaveBeenCalledWith({
      data: [{ taskId: "t3", role: "FE", resourceName: "Ann" }],
    });
    expect(writeCalls().orderRewrites).toBe(1);
  });

  it("rewrites many changed tasks in bulk instead of one update each", async () => {
    const many = Array.from({ length: 30 }, (_, index) => taskPayload({ id: `t${index}` }));
    seedStored(payload(many));
    await writeSquadPlannerState("squad-a", payload(many.map((task) => ({ ...task, feHours: 9 }))), { baseUpdatedAt: BASE });
    expect(tx.task.update).not.toHaveBeenCalled();
    expect(tx.task.deleteMany.mock.calls[0][0].where.id.in).toHaveLength(30);
    expect(tx.task.createMany.mock.calls[0][0].data).toHaveLength(30);
    expect(tx.taskAssignee.createMany.mock.calls[0][0].data).toHaveLength(30);
  });

  it("keeps a home member's row that a stale board left out, and reports it", async () => {
    const board = payload([taskPayload()]);
    seedStored(board);
    tx.personHome.findMany.mockResolvedValue([{ jiraAccountId: "acct-ann" }]);
    const result = await writeSquadPlannerState("squad-a", { ...board, resources: [] }, { baseUpdatedAt: BASE });
    expect(tx.resource.deleteMany).not.toHaveBeenCalled();
    expect(result.keptResources).toEqual([
      expect.objectContaining({ name: "Ann", jiraAccountId: "acct-ann", capacityHours: 72 }),
    ]);
  });

  it("updates a person's hours in place so their row id stays linked", async () => {
    const board = payload([taskPayload()]);
    seedStored(board);
    await writeSquadPlannerState(
      "squad-a",
      { ...board, resources: [{ name: "Ann", type: "FE", capacityHours: 54, jiraAccountId: "acct-ann" }] },
      { baseUpdatedAt: BASE },
    );
    expect(tx.resource.update).toHaveBeenCalledWith({
      where: { squadId_name: { squadId: "squad-a", name: "Ann" } },
      data: expect.objectContaining({ capacityHours: 54 }),
    });
    expect(tx.resource.deleteMany).not.toHaveBeenCalled();
    expect(tx.resource.createMany).not.toHaveBeenCalled();
  });
});
