import { describe, expect, it } from "vitest";
import type { Task } from "@/lib/scheduler/types";
import type { RemoteChangedTask } from "./remoteChanges";
import { storiesSafeToSuggestPull, tasksEligibleForPullSuggestion, tasksForSuggestedPull } from "./suggestPull";
import { buildJiraSyncedFields } from "./syncedFields";

const baseTask = (overrides: Partial<Task> = {}): Task =>
  ({
    id: "task-1",
    storyName: "Pricing Engine",
    storyLink: "https://example.atlassian.net/browse/ABC-1",
    poPriority: null,
    feDevs: [],
    feHours: 0,
    beDevs: [],
    beHours: 0,
    androidDevs: [],
    androidHours: 0,
    iosDevs: [],
    iosHours: 0,
    needsIos: false,
    integrationHours: 0,
    qcs: [],
    productManagers: [],
    qcHours: 0,
    bufferHours: 0,
    status: "In Progress",
    ...overrides,
  }) as Task;

const syncedTask = (overrides: Partial<Task> = {}): Task => {
  const task = baseTask(overrides);
  return {
    ...task,
    jira: {
      parentIssueKey: "ABC-1",
      lastPulledAt: "2026-09-29T10:00:00.000Z",
      lastPushedAt: null,
      subtasks: [],
      syncedFields: buildJiraSyncedFields(task),
    },
  };
};

const remote = (overrides: Partial<RemoteChangedTask> = {}): RemoteChangedTask => ({
  taskId: "task-1",
  keys: ["ABC-1"],
  latestUpdatedAt: "2026-09-29T12:00:00.000Z",
  neverPulled: false,
  ...overrides,
});

describe("storiesSafeToSuggestPull", () => {
  it("offers a synced story that Jira changed and the planner did not", () => {
    expect(storiesSafeToSuggestPull([syncedTask()], [remote()])).toEqual([
      { taskId: "task-1", storyName: "Pricing Engine" },
    ]);
  });

  it("leaves out a story edited in the planner", () => {
    const task = syncedTask();
    task.status = "Blocked";
    expect(storiesSafeToSuggestPull([task], [remote()])).toEqual([]);
  });

  it("leaves out a story that was never synced", () => {
    expect(storiesSafeToSuggestPull([baseTask()], [remote({ neverPulled: true })])).toEqual([]);
  });

  it("leaves out a story Jira has not changed", () => {
    expect(storiesSafeToSuggestPull([syncedTask()], [])).toEqual([]);
  });
});

describe("tasksForSuggestedPull", () => {
  it("pulls only the sensed stories that are still safe", () => {
    const sensed = syncedTask();
    const other = syncedTask({ id: "task-2", storyName: "Other", storyLink: "https://example.atlassian.net/browse/ABC-2" });
    const edited = syncedTask({ id: "task-3", storyName: "Edited", storyLink: "https://example.atlassian.net/browse/ABC-3" });
    edited.status = "Blocked";
    const discoped = syncedTask({
      id: "task-4",
      storyName: "Dropped",
      storyLink: "https://example.atlassian.net/browse/ABC-4",
      status: "Discoped",
    });
    expect(
      tasksForSuggestedPull(
        [other, edited, sensed, discoped],
        [
          { taskId: "task-3", storyName: "Edited" },
          { taskId: "task-1", storyName: "Pricing Engine" },
          { taskId: "task-4", storyName: "Dropped" },
          { taskId: "missing", storyName: "Gone" },
        ],
      ).map((task) => task.id),
    ).toEqual(["task-1"]);
  });
});

describe("tasksEligibleForPullSuggestion", () => {
  it("keeps synced stories with no local edits", () => {
    const clean = syncedTask();
    const edited = syncedTask({ id: "task-2", storyLink: "https://example.atlassian.net/browse/ABC-2" });
    edited.status = "Blocked";
    const neverSynced = baseTask({ id: "task-3", storyLink: "https://example.atlassian.net/browse/ABC-3" });
    expect(tasksEligibleForPullSuggestion([clean, edited, neverSynced]).map((task) => task.id)).toEqual(["task-1"]);
  });
});
