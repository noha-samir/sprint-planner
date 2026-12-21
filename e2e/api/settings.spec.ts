/**
 * Shared settings through the API: the story status list (add, rename on stories and their Jira snapshots, blocked
 * removal) and validation. The runner writes the original settings back after the run.
 */
import { expect, test } from "@playwright/test";
import { getAs, sendAs, state, story } from "../support/api";

test.describe.configure({ mode: "serial" });

type Status = { name: string; behavesLike: string; hiddenByDefault: boolean; excludedFromSchedule: boolean };

const readStatuses = async (request: Parameters<typeof getAs>[0]) =>
  ((await (await getAs(request, "admin", "/api/settings/board")).json()).storyStatuses ?? []) as Status[];

test("every signed-in role can read the settings", async ({ request }) => {
  for (const role of ["admin", "em", "editor", "reviewer"] as const) {
    const board = await getAs(request, role, "/api/settings/board");
    expect(board.status(), role).toBe(200);
    const sprint = await getAs(request, role, "/api/settings/sprint");
    expect(sprint.status(), role).toBe(200);
    const body = await sprint.json();
    expect(Array.isArray(body.weekendDays)).toBe(true);
  }
});

test("a new status can be added, used, renamed on stories and only then removed", async ({ request }) => {
  const original = await readStatuses(request);
  const added = await sendAs(request, "put", "admin", "/api/settings/board", {
    storyStatuses: [...original, { name: state.statusName, behavesLike: "Testing", hiddenByDefault: false, excludedFromSchedule: false }],
  });
  expect(added.status()).toBe(200);

  const board = await (await getAs(request, "editor", "/api/board")).json();
  const storyId = `e2e-${state.run}-status`;
  // Linked to a placeholder issue with a snapshot that matches, so it starts without "Needs push" (no Jira call).
  const linked = { ...story(storyId, "E2E status story", state.statusName), storyLink: "https://example.com/browse/ABC-1" };
  const snapshot = {
    storyName: linked.storyName,
    status: state.statusName,
    feHours: linked.feHours,
    beHours: linked.beHours,
    qcHours: linked.qcHours,
  };
  const saved = await sendAs(request, "post", "editor", "/api/board", {
    tasks: [...board.tasks, { ...linked, jira: { parentIssueKey: "ABC-1", subtasks: [], syncedFields: snapshot } }],
    baseUpdatedAt: board.updatedAt,
  });
  expect(saved.status()).toBe(200);

  const renamedTo = `${state.statusName} renamed`;
  const withNew = await readStatuses(request);
  const renamed = await sendAs(request, "put", "admin", "/api/settings/board", {
    storyStatuses: withNew.map((status) =>
      status.name === state.statusName ? { ...status, name: renamedTo, previousName: state.statusName } : status,
    ),
  });
  expect(renamed.status()).toBe(200);
  expect((await renamed.json()).storiesRenamed).toBe(1);
  const after = await (await getAs(request, "editor", "/api/board")).json();
  const renamedStory = (
    after.tasks as Array<{ id: string; status: string; jira?: { syncedFields?: { status: string } } }>
  ).find((task) => task.id === storyId);
  expect(renamedStory?.status).toBe(renamedTo);
  expect(renamedStory?.jira?.syncedFields?.status).toBe(renamedTo);

  const blocked = await sendAs(request, "put", "admin", "/api/settings/board", { storyStatuses: original });
  expect(blocked.status()).toBe(400);

  const cleared = await sendAs(request, "post", "editor", "/api/board", {
    tasks: (after.tasks as Array<{ id: string }>).filter((task) => task.id !== storyId),
    baseUpdatedAt: after.updatedAt,
  });
  expect(cleared.status()).toBe(200);
  const removed = await sendAs(request, "put", "admin", "/api/settings/board", { storyStatuses: original });
  expect(removed.status()).toBe(200);
});

test("invalid settings answer 400", async ({ request }) => {
  const board = await sendAs(request, "put", "admin", "/api/settings/board", { storyStatuses: "nope" });
  expect(board.status()).toBe(400);
  const sprint = await sendAs(request, "put", "admin", "/api/settings/sprint", { weekendDays: [9] });
  expect(sprint.status()).toBe(400);
});

test("reserved activities: everyone reads, only a super admin saves, a bad list is refused", async ({ request }) => {
  for (const role of ["admin", "em", "editor", "reviewer"] as const) {
    expect((await getAs(request, role, "/api/settings/capacity")).status(), role).toBe(200);
  }
  const original = (await (await getAs(request, "admin", "/api/settings/capacity")).json()).reservedActivities as Array<
    Record<string, unknown>
  >;
  expect((await sendAs(request, "put", "em", "/api/settings/capacity", { reservedActivities: original })).status()).toBe(403);

  const extra = {
    id: `${state.statusName.toLowerCase()}-activity`,
    name: `${state.statusName} activity`,
    group: "team",
    appliesTo: "all",
    when: "oneDay",
    day: 3,
    notes: "",
    hours: { junior: { hours: 1, per: "sprint" }, senior: null, staff: null, engineeringManager: null },
  };
  const saved = await sendAs(request, "put", "admin", "/api/settings/capacity", { reservedActivities: [...original, extra] });
  expect(saved.status()).toBe(200);
  const savedList = (await saved.json()).reservedActivities as Array<{ id: string; when: string; day?: number }>;
  expect(savedList).toHaveLength(original.length + 1);
  expect(savedList.find((activity) => activity.id === extra.id)).toMatchObject({ when: "oneDay", day: 3 });

  const twice = await sendAs(request, "put", "admin", "/api/settings/capacity", { reservedActivities: [extra, { ...extra, id: "other" }] });
  expect(twice.status()).toBe(400);

  const back = await sendAs(request, "put", "admin", "/api/settings/capacity", { reservedActivities: original });
  expect(back.status()).toBe(200);
});
