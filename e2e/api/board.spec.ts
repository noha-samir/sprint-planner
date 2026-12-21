/** Board save and read through the API and the real database: round trip, conflicts, polling, limits. */
import { expect, test } from "@playwright/test";
import { getAs, headersFor, sendAs, state, story } from "../support/api";

test.describe.configure({ mode: "serial" });

test("an editor's save is read back from the database", async ({ request }) => {
  const before = await (await getAs(request, "editor", "/api/board")).json();
  const saved = await sendAs(request, "post", "editor", "/api/board", {
    tasks: [story(`e2e-${state.run}-1`, "E2E story one"), story(`e2e-${state.run}-2`, "E2E story two", "In Progress")],
    baseUpdatedAt: before.updatedAt ?? null,
  });
  expect(saved.status()).toBe(200);
  const after = await (await getAs(request, "reviewer", "/api/board")).json();
  const names = (after.tasks as Array<{ storyName: string }>).map((task) => task.storyName);
  expect(names).toEqual(expect.arrayContaining(["E2E story one", "E2E story two"]));
  const otherSquad = await (await getAs(request, "otherEm", "/api/board", state.squads.south)).json();
  expect((otherSquad.tasks ?? []) as unknown[]).toHaveLength(0);
});

test("a save based on an old version answers 409", async ({ request }) => {
  const current = await (await getAs(request, "editor", "/api/board")).json();
  const first = await sendAs(request, "post", "editor", "/api/board", {
    tasks: current.tasks,
    baseUpdatedAt: current.updatedAt,
  });
  expect(first.status()).toBe(200);
  const stale = await sendAs(request, "post", "editor", "/api/board", {
    tasks: current.tasks,
    baseUpdatedAt: current.updatedAt,
  });
  expect(stale.status()).toBe(409);
  expect(await stale.json()).toMatchObject({ code: "STALE_WRITE" });
});

test("an unchanged board answers 304 to a poll", async ({ request }) => {
  const first = await getAs(request, "editor", "/api/board");
  const etag = first.headers()["etag"];
  expect(etag).toBeTruthy();
  const poll = await request.get("/api/board", { headers: { ...headersFor("editor"), "if-none-match": etag } });
  expect(poll.status()).toBe(304);
});

test("an oversized save answers 413 and changes nothing", async ({ request }) => {
  const before = await (await getAs(request, "editor", "/api/board")).json();
  const huge = "x".repeat(9 * 1024 * 1024);
  const response = await sendAs(request, "post", "editor", "/api/board", {
    tasks: [story(`e2e-${state.run}-big`, huge)],
    baseUpdatedAt: before.updatedAt,
  });
  expect(response.status()).toBe(413);
  const after = await (await getAs(request, "editor", "/api/board")).json();
  expect(after.updatedAt).toBe(before.updatedAt);
});

test("an invalid save answers 400 without internal details", async ({ request }) => {
  const response = await sendAs(request, "post", "editor", "/api/board", { tasks: "not a list" });
  expect(response.status()).toBe(400);
  const body = await response.json();
  expect(JSON.stringify(body)).not.toMatch(/prisma|stack|at \w+ \(/i);
});

test("History is readable for the squad", async ({ request }) => {
  const response = await getAs(request, "reviewer", "/api/history");
  expect(response.status()).toBe(200);
});

test("only a super admin changes the squad's release ordering", async ({ request }) => {
  const board = await (await getAs(request, "em", "/api/board")).json();
  const current = board.config?.releaseStrategy ?? "earliestStoriesFirst";
  const other = current === "latestReleaseOnly" ? "earliestStoriesFirst" : "latestReleaseOnly";
  const byEm = await sendAs(request, "post", "em", "/api/board", {
    tasks: board.tasks,
    resources: board.resources,
    config: { ...board.config, releaseStrategy: other },
    baseUpdatedAt: board.updatedAt,
  });
  expect(byEm.status()).toBe(403);
  expect((await byEm.json()).error).toContain("release ordering");

  const byAdmin = await sendAs(request, "post", "admin", "/api/board", {
    tasks: board.tasks,
    resources: board.resources,
    config: { ...board.config, releaseStrategy: other },
    baseUpdatedAt: board.updatedAt,
  });
  expect(byAdmin.status()).toBe(200);
  const changed = await (await getAs(request, "em", "/api/board")).json();
  expect(changed.config.releaseStrategy).toBe(other);
  const back = await sendAs(request, "post", "admin", "/api/board", {
    tasks: changed.tasks,
    resources: changed.resources,
    config: { ...changed.config, releaseStrategy: current },
    baseUpdatedAt: changed.updatedAt,
  });
  expect(back.status()).toBe(200);
});
