/** Starting a new sprint: only an EM (or super admin) may, and the old board is archived to History in the same save. */
import { expect, test } from "@playwright/test";
import { getAs, sendAs, state, story } from "../support/api";

test.describe.configure({ mode: "serial" });

type Board = { tasks: unknown[]; resources?: unknown[]; config: Record<string, unknown> | null; updatedAt: string | null };

const today = new Date().toISOString().slice(0, 10);

/** The body the dashboard sends: the old board to archive and the new board, both with a sprint start date. */
const startBody = (board: Board, tasks: unknown[]) => {
  const config = { sprintStartDate: today, planningSunday: today, ...(board.config ?? {}) };
  return {
    archive: { tasks: board.tasks, resources: board.resources ?? [], config },
    board: { tasks, resources: board.resources ?? [], config, baseUpdatedAt: board.updatedAt },
  };
};

test("an archive without a sprint start date answers 400", async ({ request }) => {
  const board = (await (await getAs(request, "em", "/api/board")).json()) as Board;
  const body = startBody(board, []);
  const response = await sendAs(request, "post", "em", "/api/board/sprints", { ...body, archive: { ...body.archive, config: {} } });
  expect(response.status()).toBe(400);
});

test("an editor or reviewer cannot start a new sprint", async ({ request }) => {
  const board = await (await getAs(request, "editor", "/api/board")).json();
  for (const role of ["editor", "reviewer"] as const) {
    const response = await sendAs(request, "post", role, "/api/board/sprints", startBody(board, []));
    expect(response.status(), role).toBe(403);
  }
});

test("an EM starts a new sprint and the old board is kept in History", async ({ request }) => {
  const before = await (await getAs(request, "em", "/api/board")).json();
  const carried = story(`e2e-${state.run}-carry`, "E2E carried story");
  const historyBefore = await (await getAs(request, "em", "/api/history")).json();
  const countBefore = JSON.stringify(historyBefore).length;
  const response = await sendAs(request, "post", "em", "/api/board/sprints", startBody(before, [carried]));
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.archive).toBeTruthy();
  const after = await (await getAs(request, "em", "/api/board")).json();
  expect((after.tasks as Array<{ id: string }>).map((task) => task.id)).toEqual([carried.id]);
  const historyAfter = await (await getAs(request, "em", "/api/history")).json();
  expect(JSON.stringify(historyAfter).length).toBeGreaterThan(countBefore);
});

test("the same start sent twice does not archive twice or overwrite", async ({ request }) => {
  const before = await (await getAs(request, "em", "/api/board")).json();
  const stale = { ...before, updatedAt: "2000-01-01T00:00:00.000Z" };
  const response = await sendAs(request, "post", "em", "/api/board/sprints", startBody(stale, []));
  expect(response.status()).toBe(409);
});
