import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));

import { writeSprintArchive } from "./archive";
import type { Config, Resource, Task } from "@/lib/scheduler/types";

const config = { sprintStartDate: "2026-12-06", planningSunday: "2026-12-06", hoursPerDay: 8 } as unknown as Config;
const tasks = [{ id: "t1", storyName: "Login", carryToNextSprint: true }] as unknown as Task[];
const resources = [{ name: "Ann", type: "FE" }] as unknown as Resource[];

const makeDb = (latest: unknown) => ({
  squad: { findUnique: vi.fn().mockResolvedValue({ id: "north" }) },
  sprintHistory: { findFirst: vi.fn().mockResolvedValue(latest), create: vi.fn().mockResolvedValue({}) },
});

describe("writeSprintArchive", () => {
  it("saves a new archive with its summary", async () => {
    const db = makeDb(null);
    const { item, alreadyArchived } = await writeSprintArchive(db as never, "north", { tasks, resources, config });
    expect(alreadyArchived).toBe(false);
    expect(item.summary).toEqual({ totalTasks: 1, carryOverTasks: 1, totalResources: 1 });
    expect(db.sprintHistory.create).toHaveBeenCalledTimes(1);
  });

  it("returns the existing archive when the same board was already archived", async () => {
    const db = makeDb({
      id: "a1",
      squadId: "north",
      archivedAt: new Date("2026-12-06T10:00:00.000Z"),
      sprintStartDate: config.sprintStartDate,
      planningSunday: config.planningSunday,
      tasksSnapshot: tasks,
      resourcesSnapshot: resources,
      configSnapshot: config,
      totalTasks: 1,
      carryOverTasks: 1,
      totalResources: 1,
    });
    const { item, alreadyArchived } = await writeSprintArchive(db as never, "north", { tasks, resources, config });
    expect(alreadyArchived).toBe(true);
    expect(item.id).toBe("a1");
    expect(db.sprintHistory.create).not.toHaveBeenCalled();
  });

  it("refuses an unknown squad", async () => {
    const db = makeDb(null);
    db.squad.findUnique.mockResolvedValue(null);
    await expect(writeSprintArchive(db as never, "nope", { tasks, resources, config })).rejects.toThrow("Unknown squad");
  });
});
