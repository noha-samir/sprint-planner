/**
 * Saving board settings: app ids are never removed, a renamed status is renamed on stories and their Jira snapshots,
 * a used status stays.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultStoryStatusCatalog, isTestingTaskStatus, setStoryStatusCatalog } from "@/lib/scheduler/taskStatus";
import { mobileAppsFromFlags } from "./boardSettings";
import { writeBoardSettings } from "./boardSettingsStore";

const db = vi.hoisted(() => {
  const tx = {
    task: { count: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
    sprintConfig: { updateMany: vi.fn() },
    boardSettings: { upsert: vi.fn() },
    $executeRaw: vi.fn(),
  };
  return {
    tx,
    prisma: {
      boardSettings: { findUnique: vi.fn() },
      task: { findMany: vi.fn() },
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
  db.prisma.task.findMany.mockResolvedValue([{ mobileApp: "orbit" }, { mobileApp: "none" }, { mobileApp: "field-app" }]);
  db.tx.task.count.mockResolvedValue(0);
  db.tx.task.findMany.mockResolvedValue([{ squadId: "north" }, { squadId: "south" }]);
  db.tx.task.updateMany.mockResolvedValue({ count: 3 });
  db.tx.$executeRaw.mockResolvedValue(2);
});

/** Values passed to each raw SQL call (the template parts are left out). */
const rawSqlValues = () => db.tx.$executeRaw.mock.calls.map((call: unknown[]) => call.slice(1));

afterEach(() => setStoryStatusCatalog(null));

const storyApps = mobileAppsFromFlags(["orbit", "field-app"]);

describe("mobileAppsFromFlags", () => {
  it("builds one visible app per flag stories use, named from the id", () => {
    expect(mobileAppsFromFlags(["orbit", "none", "field-app", "orbit", " "])).toEqual([
      { id: "field-app", name: "Field app", hidden: false },
      { id: "orbit", name: "Orbit", hidden: false },
    ]);
  });
});

describe("writeBoardSettings", () => {
  it("refuses to drop a saved app", async () => {
    await expect(writeBoardSettings({ mobileApps: [storyApps[0]] })).rejects.toMatchObject({ status: 400 });
    expect(db.tx.boardSettings.upsert).not.toHaveBeenCalled();
  });

  it("saves apps without touching the statuses", async () => {
    const mobileApps = [...storyApps, { id: "courier", name: "Courier", hidden: false }];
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

  it("renames the status in the stored Jira snapshots too, so linked stories do not show Needs push", async () => {
    await writeBoardSettings({ storyStatuses: withEdits((name) => (name === "Testing" ? "QA" : name)) });
    expect(String(db.tx.$executeRaw.mock.calls[0][0].join("?"))).toContain('UPDATE "TaskJiraLink"');
    // [new value, old value]: old → placeholder, then placeholder → new.
    expect(rawSqlValues()).toEqual([
      ["__status_rename_0__", "Testing"],
      ["QA", "__status_rename_0__"],
    ]);
  });

  it("swaps two status names in the snapshots without merging them", async () => {
    await writeBoardSettings({
      storyStatuses: withEdits((name) => (name === "Testing" ? "STAGING" : name === "STAGING" ? "Testing" : name)),
    });
    const values = rawSqlValues();
    expect(values).toHaveLength(4);
    expect(values.slice(2)).toEqual(
      expect.arrayContaining([
        ["STAGING", values[0][0]],
        ["Testing", values[1][0]],
      ]),
    );
  });

  it("leaves the snapshots alone when no status is renamed", async () => {
    await writeBoardSettings({ storyStatuses: withEdits((name) => name) });
    expect(db.tx.$executeRaw).not.toHaveBeenCalled();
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
