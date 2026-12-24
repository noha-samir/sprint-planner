import { describe, expect, it } from "vitest";
import type { Resource, Task } from "@/lib/scheduler/types";
import { buildJiraSyncedFields, listJiraPendingChanges } from "@/lib/integrations/jira/syncedFields";
import { usePlannerStore } from "./usePlannerStore";

const makeTask = (id: string): Task => ({
  id,
  storyName: `Story ${id}`,
  storyLink: "",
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
  integrationFlags: {
    needsDevOps: false,
    needsCdc: false,
    needsDbSync: false,
    needsOtherSquad: false,
    needsThirdParty: false,
  },
  qcs: [],
  productManagers: [],
  qcHours: 0,
  bufferHours: 0,
  carryToNextSprint: false,
  status: "To Do",
});

describe("applyTaskPatches", () => {
  it("applies every patch with a single store update", () => {
    usePlannerStore.setState({ tasks: [makeTask("a"), makeTask("b"), makeTask("c")] });
    let updates = 0;
    const unsubscribe = usePlannerStore.subscribe(() => {
      updates += 1;
    });

    usePlannerStore.getState().applyTaskPatches([
      { id: "a", patch: { status: "In Progress" } },
      { id: "b", patch: { feHours: 6 } },
      { id: "missing", patch: { status: "Testing" } },
    ]);
    unsubscribe();

    const byId = new Map(usePlannerStore.getState().tasks.map((task) => [task.id, task]));
    expect(updates).toBe(1);
    expect(byId.get("a")?.status).toBe("In Progress");
    expect(byId.get("b")?.feHours).toBe(6);
    expect(byId.get("c")?.status).toBe("To Do");
  });

  it("clears order and renumbers the rest when a story moves to Production", () => {
    usePlannerStore.setState({
      tasks: [
        { ...makeTask("a"), poPriority: 1, status: "In Progress" },
        { ...makeTask("b"), poPriority: 2, status: "Testing" },
        { ...makeTask("c"), poPriority: 3, status: "To Do" },
        { ...makeTask("old"), poPriority: 4, status: "Production" },
      ],
    });

    usePlannerStore.getState().updateTask("b", { status: "Production" });

    const byId = new Map(usePlannerStore.getState().tasks.map((task) => [task.id, task]));
    expect(byId.get("b")?.status).toBe("Production");
    expect(byId.get("b")?.poPriority).toBeNull();
    expect(byId.get("old")?.poPriority).toBeNull();
    expect(byId.get("a")?.poPriority).toBe(1);
    expect(byId.get("c")?.poPriority).toBe(2);
  });

  it("renumbers once when several stories are set to Production together", () => {
    usePlannerStore.setState({
      tasks: [
        { ...makeTask("a"), poPriority: 1, status: "In Progress" },
        { ...makeTask("b"), poPriority: 2, status: "Testing" },
        { ...makeTask("c"), poPriority: 5, status: "To Do" },
      ],
    });

    usePlannerStore.getState().updateTasks(["a", "b"], { status: "Production" });

    const byId = new Map(usePlannerStore.getState().tasks.map((task) => [task.id, task]));
    expect(byId.get("a")?.poPriority).toBeNull();
    expect(byId.get("b")?.poPriority).toBeNull();
    expect(byId.get("c")?.poPriority).toBe(1);
  });

  it("marks open subtasks Done when the story moves to Production", () => {
    usePlannerStore.setState({
      tasks: [
        {
          ...makeTask("a"),
          status: "In Progress",
          jira: {
            parentIssueKey: "ABC-1",
            lastPushedAt: null,
            subtasks: [
              { key: "ABC-2", role: "fe", assigneeName: "Jordan", hours: 4, status: "In Progress" },
              { key: "ABC-3", role: "be", assigneeName: "Quinn", hours: 2, status: "Cancelled" },
            ],
          },
        },
      ],
    });

    usePlannerStore.getState().updateTask("a", { status: "Production" });

    expect(usePlannerStore.getState().tasks[0]?.jira?.subtasks.map((row) => [row.key, row.status])).toEqual([
      ["ABC-2", "Done"],
      ["ABC-3", "Cancelled"],
    ]);
  });

  it("keeps the subtask status a pull just read, even when that pull sets Production", () => {
    const jira = {
      parentIssueKey: "ABC-1",
      lastPushedAt: null,
      lastPulledAt: "2026-11-23T12:00:00.000Z",
      subtasks: [{ key: "ABC-2", role: "fe" as const, assigneeName: "Jordan", hours: 4, status: "In Progress" }],
    };
    usePlannerStore.setState({
      tasks: [{ ...makeTask("a"), status: "In Progress", jira: { ...jira, lastPulledAt: null } }],
    });

    usePlannerStore.getState().applyTaskPatches([{ id: "a", patch: { status: "Production", jira } }]);

    expect(usePlannerStore.getState().tasks[0]?.jira?.subtasks[0]?.status).toBe("In Progress");
  });

  it("does nothing when no patch changes a task", () => {
    usePlannerStore.setState({ tasks: [makeTask("a")] });
    let updates = 0;
    const unsubscribe = usePlannerStore.subscribe(() => {
      updates += 1;
    });

    usePlannerStore.getState().applyTaskPatches([{ id: "a", patch: { status: "To Do" } }]);
    unsubscribe();

    expect(updates).toBe(0);
  });

  describe("Jira baseline follows the roster role rules", () => {
    const resources: Resource[] = [
      { name: "Parker Quinn", type: "BE" },
      { name: "Avery Chen", type: "OtherSquad" },
    ];
    const linkedTask = (): Task => {
      const task = { ...makeTask("a"), storyLink: "https://example.atlassian.net/browse/ABC-1", beHours: 11 };
      task.beDevs = ["Parker Quinn"];
      return task;
    };
    const jiraWithOtherSquadDev = (task: Task): Task["jira"] => ({
      parentIssueKey: "ABC-1",
      lastPushedAt: null,
      lastPulledAt: null,
      subtasks: [],
      syncedFields: {
        ...buildJiraSyncedFields(task),
        beDevs: ["Parker Quinn", "Avery Chen"],
      },
    });

    it("drops an Other squad dev from the baseline on a Jira-only patch, so nothing is pending", () => {
      const task = linkedTask();
      usePlannerStore.setState({ tasks: [task], resources });
      usePlannerStore.getState().applyTaskPatches([{ id: "a", patch: { jira: jiraWithOtherSquadDev(task) } }]);

      const saved = usePlannerStore.getState().tasks[0]!;
      expect(saved.jira?.syncedFields?.beDevs).toEqual(["Parker Quinn"]);
      expect(listJiraPendingChanges(saved)).toEqual([]);
    });

    it("clears the pending change when Revert puts the Jira names back", () => {
      const task = linkedTask();
      task.jira = jiraWithOtherSquadDev(task);
      usePlannerStore.setState({ tasks: [task], resources });
      usePlannerStore.getState().applyTaskPatches([
        { id: "a", patch: { beDevs: ["Parker Quinn", "Avery Chen"] } },
      ]);

      const saved = usePlannerStore.getState().tasks[0]!;
      expect(saved.beDevs).toEqual(["Parker Quinn"]);
      expect(listJiraPendingChanges(saved)).toEqual([]);
    });
  });
});
