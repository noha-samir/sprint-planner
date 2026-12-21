/** Sign-in, roles and squad scope on the API, against the real database. */
import { expect, test } from "@playwright/test";
import { getAs, headersFor, sendAs, state } from "../support/api";

test.describe("signed out", () => {
  for (const url of ["/api/board", "/api/settings/board", "/api/settings/sprint", "/api/access", "/api/history", "/api/people"]) {
    test(`GET ${url} answers 401`, async ({ request }) => {
      const response = await getAs(request, null, url);
      expect(response.status()).toBe(401);
      expect(await response.json()).toMatchObject({ code: "UNAUTHENTICATED" });
    });
  }

  test("a write answers 401", async ({ request }) => {
    const response = await sendAs(request, "post", null, "/api/board", { tasks: [] });
    expect(response.status()).toBe(401);
  });
});

test.describe("roles and squads", () => {
  test("every role can read its own squad's board", async ({ request }) => {
    for (const role of ["admin", "em", "editor", "reviewer"] as const) {
      const response = await getAs(request, role, "/api/board");
      expect(response.status(), role).toBe(200);
    }
  });

  test("a squad outside the session answers 403", async ({ request }) => {
    const response = await getAs(request, "otherEm", "/api/board", state.squads.north);
    expect(response.status()).toBe(403);
    const unknown = await getAs(request, "editor", "/api/board", `${state.squads.north}-missing`);
    expect(unknown.status()).toBe(403);
  });

  test("a reviewer cannot save the board", async ({ request }) => {
    const board = await (await getAs(request, "reviewer", "/api/board")).json();
    const response = await sendAs(request, "post", "reviewer", "/api/board", { tasks: [], baseUpdatedAt: board.updatedAt ?? null });
    expect(response.status()).toBe(403);
  });

  test("only a super admin can change shared settings", async ({ request }) => {
    for (const role of ["em", "editor", "reviewer"] as const) {
      const board = await sendAs(request, "put", role, "/api/settings/board", { mobileApps: [] });
      expect(board.status(), role).toBe(403);
      const sprint = await sendAs(request, "put", role, "/api/settings/sprint", { hoursPerDay: 8 });
      expect(sprint.status(), role).toBe(403);
    }
  });

  test("the super admin can read a real squad without changing it", async ({ request }) => {
    test.skip(!state.squads.realSquadId, "no other squad on this database");
    const response = await getAs(request, "admin", "/api/board", state.squads.realSquadId ?? undefined);
    expect(response.status()).toBe(200);
  });

  test("a write from another site answers 403", async ({ request }) => {
    const response = await request.post("/api/board", {
      headers: { ...headersFor("editor"), origin: "https://elsewhere.example" },
      data: { tasks: [] },
    });
    expect(response.status()).toBe(403);
  });

  test("Access lists only the squads the user may see", async ({ request }) => {
    const response = await getAs(request, "em", "/api/access");
    expect(response.status()).toBe(200);
    const body = await response.json();
    const squadIds = (body.squads as Array<{ id: string }>).map((squad) => squad.id);
    expect(squadIds).toContain(state.squads.north);
    expect(squadIds).not.toContain(state.squads.south);
  });
});

test.describe("turning access off", () => {
  test("signs the person out at once", async ({ request }) => {
    expect((await getAs(request, "revoked", "/api/board")).status()).toBe(200);
    const off = await sendAs(request, "patch", "admin", "/api/access", { email: state.emails.revoked, plannerAccess: false });
    expect(off.status()).toBe(200);
    expect((await getAs(request, "revoked", "/api/board")).status()).toBe(401);
  });
});

test("capacity level: the super admin sets it, others without a home-squad right are refused", async ({ request }) => {
  const editor = state.emails.editor;
  const saved = await sendAs(request, "put", "admin", "/api/access/level", { email: editor, level: "senior" });
  expect(saved.status()).toBe(200);
  const access = await (await getAs(request, "admin", "/api/access")).json();
  const row = (access.users as Array<{ email: string; level?: string | null }>).find((user) => user.email === editor);
  expect(row?.level).toBe("senior");
  // The test people have no home squad, so only the super admin may set their level.
  for (const role of ["em", "otherEm", "editor", "reviewer"] as const) {
    const refused = await sendAs(request, "put", role, "/api/access/level", { email: editor, level: "junior" });
    expect(refused.status(), role).toBe(403);
  }
  const cleared = await sendAs(request, "put", "admin", "/api/access/level", { email: editor, level: null });
  expect(cleared.status()).toBe(200);
});

test("1-1 day: the squad's EM or a super admin sets a home person's day; others are refused", async ({ request }) => {
  const { developer, squads } = state;
  const url = "/api/people/one-to-one-day";
  const dayOnRoster = async () => {
    const body = await (await getAs(request, "em", "/api/people")).json();
    const person = (body.people as Array<{ accountId: string; oneToOneDay?: number | null }>).find(
      (item) => item.accountId === developer.accountId,
    );
    return person?.oneToOneDay ?? null;
  };
  const saved = await sendAs(request, "put", "em", url, { accountId: developer.accountId, day: 3 });
  expect(saved.status()).toBe(200);
  expect(await dayOnRoster()).toBe(3);
  for (const role of ["editor", "reviewer", "otherEm"] as const) {
    const refused = await sendAs(request, "put", role, url, { accountId: developer.accountId, day: 4 });
    expect(refused.status(), role).toBe(403);
  }
  // On their own squad the other EM may set days, but the developer is not one of its home people.
  const elsewhere = await sendAs(request, "put", "otherEm", url, { accountId: developer.accountId, day: 4 }, squads.south);
  expect(elsewhere.status()).toBe(404);
  expect((await sendAs(request, "put", "em", url, { accountId: developer.accountId, day: 0 })).status()).toBe(400);
  const cleared = await sendAs(request, "put", "admin", url, { accountId: developer.accountId, day: null });
  expect(cleared.status()).toBe(200);
  expect(await dayOnRoster()).toBeNull();
});

test("capacity Jira hours: members read the saved hours; a refresh without a Jira sign-in fails cleanly", async ({ request }) => {
  for (const role of ["admin", "em", "editor", "reviewer"] as const) {
    const response = await getAs(request, role, "/api/capacity/jira-hours");
    expect(response.status(), role).toBe(200);
    expect((await response.json()).hours, role).toBeNull();
  }
  // The test people have no Jira sign-in, and the test server blocks every outgoing request.
  const refresh = await sendAs(request, "post", "em", "/api/capacity/jira-hours", {});
  expect(refresh.status()).toBeGreaterThanOrEqual(400);
  expect(refresh.status()).toBeLessThan(600);
  expect(JSON.stringify(await refresh.json())).not.toMatch(/ECONN|password|stack/i);
});
