/** The Jira hours cache: one row per squad, bad stored values dropped on read. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readSquadJiraHours, saveSquadJiraHours } from "./jiraHoursStore";

const db = vi.hoisted(() => ({ prisma: { capacityJiraHours: { findMany: vi.fn(), upsert: vi.fn() } } }));
vi.mock("@/lib/db/prisma", () => ({ prisma: db.prisma }));

beforeEach(() => vi.clearAllMocks());

describe("jira hours store", () => {
  it("reads nothing for no squads, and drops non-number hours", async () => {
    expect(await readSquadJiraHours([])).toEqual([]);
    expect(db.prisma.capacityJiraHours.findMany).not.toHaveBeenCalled();
    db.prisma.capacityJiraHours.findMany.mockResolvedValue([
      {
        squadId: "north",
        hoursByAccount: { a: 3, b: "x", c: null },
        unassignedHours: 1,
        subtaskCount: 2,
        truncated: false,
        storyKeys: { development: ["P-1", 5, ""], testing: "x" },
        fetchedAt: new Date("2026-12-15T10:00:00.000Z"),
      },
    ]);
    expect(await readSquadJiraHours(["north"])).toEqual([
      { squadId: "north", hoursByAccount: { a: 3 }, unassignedHours: 1, subtaskCount: 2, truncated: false, storyKeys: { development: ["P-1"], testing: [] }, fetchedAt: "2026-12-15T10:00:00.000Z" },
    ]);
  });

  it("saves one row per squad", async () => {
    const at = new Date("2026-12-15T11:00:00.000Z");
    const result = await saveSquadJiraHours(
      { squadId: "north", hoursByAccount: { a: 4 }, unassignedHours: 0, subtaskCount: 1, truncated: false, storyKeys: null },
      at,
    );
    expect(result.fetchedAt).toBe(at.toISOString());
    expect(db.prisma.capacityJiraHours.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { squadId: "north" } }));
  });
});
