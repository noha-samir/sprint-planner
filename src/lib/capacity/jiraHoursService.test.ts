/** Capacity Jira hours: the squad's own read plus lent hours; refresh reuses recent reads and keeps going past a lent squad's failure. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getTracker, readSquadJiraConfig } from "@/lib/tracker";
import { readSquadJiraHours, saveSquadJiraHours } from "./jiraHoursStore";
import { currentJiraSprintId, loadCapacityJiraHours, refreshCapacityJiraHours } from "./jiraHoursService";

const db = vi.hoisted(() => ({
  prisma: {
    personHome: { findMany: vi.fn() },
    personBorrow: { findMany: vi.fn() },
    squad: { findMany: vi.fn() },
    task: { groupBy: vi.fn() },
  },
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: db.prisma }));
vi.mock("./jiraHoursStore", () => ({ readSquadJiraHours: vi.fn(), saveSquadJiraHours: vi.fn() }));
vi.mock("@/lib/tracker", () => {
  const openSprintHours = vi.fn();
  return { getTracker: () => ({ capacity: { openSprintHours } }), readSquadJiraConfig: vi.fn() };
});

const openSprintHours = getTracker().capacity.openSprintHours as unknown as ReturnType<typeof vi.fn>;
const NOW = Date.parse("2026-12-15T12:00:00.000Z");
const read = (squadId: string, hoursByAccount: Record<string, number>, ageMs: number) => ({
  squadId,
  hoursByAccount,
  unassignedHours: 0,
  subtaskCount: 1,
  truncated: false,
  storyKeys: null,
  fetchedAt: new Date(NOW - ageMs).toISOString(),
});

beforeEach(() => {
  vi.resetAllMocks();
  db.prisma.personHome.findMany.mockResolvedValue([{ jiraAccountId: "home-1" }, { jiraAccountId: "home-2" }]);
  db.prisma.personBorrow.findMany.mockResolvedValue([{ borrowingSquadId: "south" }, { borrowingSquadId: "south" }]);
  db.prisma.squad.findMany.mockResolvedValue([{ id: "south", name: "South" }]);
  db.prisma.task.groupBy.mockResolvedValue([]);
  vi.mocked(readSquadJiraConfig).mockResolvedValue({} as never);
  openSprintHours.mockResolvedValue({ hoursByAccount: {}, unassignedHours: 0, subtaskCount: 0, truncated: false, storyKeys: { development: [], testing: [] } });
});

describe("loadCapacityJiraHours", () => {
  it("returns the squad's read and only its home people's hours on the borrowing squad", async () => {
    vi.mocked(readSquadJiraHours).mockResolvedValue([
      read("north", { "home-1": 10 }, 0),
      read("south", { "home-1": 6, stranger: 30 }, 0),
    ]);
    const result = await loadCapacityJiraHours("north");
    expect(readSquadJiraHours).toHaveBeenCalledWith(["north", "south"]);
    expect(result.hours?.hoursByAccount).toEqual({ "home-1": 10 });
    expect(result.lent).toEqual([
      { squadId: "south", squadName: "South", hoursByAccount: { "home-1": 6 }, fetchedAt: new Date(NOW).toISOString() },
    ]);
    expect(openSprintHours).not.toHaveBeenCalled();
  });
});

describe("refreshCapacityJiraHours", () => {
  it("reads the squad and each borrowing squad once, skipping reads from the last minute", async () => {
    vi.mocked(readSquadJiraHours).mockResolvedValue([read("north", {}, 5_000), read("south", {}, 600_000)]);
    await refreshCapacityJiraHours("north", {} as never, NOW);
    expect(readSquadJiraConfig).toHaveBeenCalledTimes(1);
    expect(readSquadJiraConfig).toHaveBeenCalledWith("south");
    expect(saveSquadJiraHours).toHaveBeenCalledTimes(1);
  });

  it("turns a borrowing squad's failure into a warning, but throws the squad's own failure", async () => {
    vi.mocked(readSquadJiraHours).mockResolvedValue([]);
    openSprintHours
      .mockResolvedValueOnce({ hoursByAccount: {}, unassignedHours: 0, subtaskCount: 0, truncated: false, storyKeys: { development: [], testing: [] } })
      .mockRejectedValueOnce(Object.assign(new Error("Set the Jira project first."), { status: 400 }));
    const result = await refreshCapacityJiraHours("north", {} as never, NOW);
    expect(result.warnings).toEqual(["South: Set the Jira project first."]);

    openSprintHours.mockReset().mockRejectedValue(new Error("down"));
    await expect(refreshCapacityJiraHours("north", {} as never, NOW)).rejects.toThrow("down");
  });
});

describe("currentJiraSprintId", () => {
  it("picks the active sprint most of the board's stories are in, and none without one", async () => {
    db.prisma.task.groupBy.mockResolvedValue([
      { jiraSprintId: 7, _count: { _all: 2 } },
      { jiraSprintId: 9, _count: { _all: 5 } },
    ]);
    expect(await currentJiraSprintId("north")).toBe(9);
    db.prisma.task.groupBy.mockResolvedValue([]);
    expect(await currentJiraSprintId("north")).toBeNull();
  });

  it("reads Jira for that sprint only", async () => {
    vi.mocked(readSquadJiraHours).mockResolvedValue([]);
    db.prisma.personBorrow.findMany.mockResolvedValue([]);
    db.prisma.task.groupBy.mockResolvedValue([{ jiraSprintId: 9, _count: { _all: 3 } }]);
    await refreshCapacityJiraHours("north", {} as never, NOW);
    expect(openSprintHours).toHaveBeenCalledWith({}, {}, 9);
  });
});
