/** Saving board settings: app ids are never removed, a renamed status is renamed on stories, a used status stays. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultStoryStatusCatalog, isTestingTaskStatus, setStoryStatusCatalog } from "@/lib/scheduler/taskStatus";
import { DEFAULT_MOBILE_APPS } from "./boardSettings";
import { writeBoardSettings } from "./boardSettingsStore";

const db = vi.hoisted(() => {
  const tx = {
    task: { count: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    sprintConfig: { updateMany: vi.fn() },
    boardSettings: { upsert: vi.fn() },
  };
  return {
    tx,
    prisma: {
      boardSettings: { findUnique: vi.fn() },
      $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    },
  };
});

vi.mock("@/lib/db/prisma", () => ({ prisma: db.prisma }));

const withEdits = (edit: (name: string) => string) =>
  defaultStoryStatusCatalog().map((status) => ({ ...status, previousName: status.name, name: edit(status.name) }));

beforeEach(() => {
  vi.clearAllMocks();
  db.prisma.boardSettings.findUnique.mockResolvedValue(null);
  db.tx.task.count.mockResolvedValue(0);
  db.tx.task.findMany.mockResolvedValue([{ squadId: "north" }, { squadId: "south" }]);
  db.tx.task.updateMany.mockResolvedValue({ count: 3 });
});

afterEach(() => setStoryStatusCatalog(null));

describe("writeBoardSettings", () => {
  it("refuses to drop a saved app", async () => {
    await expect(writeBoardSettings({ mobileApps: [DEFAULT_MOBILE_APPS[0]] })).rejects.toMatchObject({ status: 400 });
    expect(db.tx.boardSettings.upsert).not.toHaveBeenCalled();
  });

  it("saves apps without touching the statuses", async () => {
    const mobileApps = [...DEFAULT_MOBILE_APPS, { id: "courier", name: "Courier", hidden: false }];
    const result = await writeBoardSettings({ mobileApps });
    expect(result.settings.mobileApps).toEqual(mobileApps);
    expect(result.settings.storyStatuses).toEqual(defaultStoryStatusCatalog());
    expect(db.tx.task.updateMany).not.toHaveBeenCalled();
  });

  it("renames a status on every story through a placeholder and bumps those boards' version", async () => {
    const result = await writeBoardSettings({ storyStatuses: withEdits((name) => (name === "Testing" ? "QA" : name)) });
    expect(db.tx.task.updateMany).toHaveBeenNthCalledWith(1, {
      where: { status: { equals: "Testing", mode: "insensitive" } },
      data: { status: "__status_rename_0__" },
    });
    expect(db.tx.task.updateMany).toHaveBeenNthCalledWith(2, {
      where: { status: "__status_rename_0__" },
      data: { status: "QA" },
    });
    expect(db.tx.sprintConfig.updateMany).toHaveBeenCalledWith({
      where: { squadId: { in: ["north", "south"] } },
      data: { updatedAt: expect.any(Date) },
    });
    expect(result.storiesRenamed).toBe(3);
    expect(isTestingTaskStatus("QA")).toBe(true);
  });

  it("refuses to remove a status that stories still use", async () => {
    db.tx.task.count.mockResolvedValue(2);
    const list = defaultStoryStatusCatalog()
      .filter((status) => status.name !== "STAGING")
      .map((status) => ({ ...status, previousName: status.name }));
    await expect(writeBoardSettings({ storyStatuses: list })).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining("STAGING is still used by 2 stories"),
    });
    expect(db.tx.boardSettings.upsert).not.toHaveBeenCalled();
  });

  it("removes an unused status", async () => {
    const list = defaultStoryStatusCatalog()
      .filter((status) => status.name !== "STAGING")
      .map((status) => ({ ...status, previousName: status.name }));
    const result = await writeBoardSettings({ storyStatuses: list });
    expect(result.settings.storyStatuses.map((status) => status.name)).not.toContain("STAGING");
  });
});
