/**
 * Tracker (Jira) routes with Jira unreachable: the test squads have no Jira settings and the test
 * server blocks every outgoing request. The routes must refuse cleanly, never with a raw 500.
 */
import { expect, test } from "@playwright/test";
import { getAs, sendAs, state } from "../support/api";

const cleanFailure = async (status: number, body: string) => {
  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).not.toBe(500);
  expect(body).not.toMatch(/prisma|stack|ECONN|fetch failed/i);
};

test("push and pull of a story fail cleanly without Jira", async ({ request }) => {
  for (const action of ["push", "pull"]) {
    const response = await sendAs(request, "post", "editor", `/api/tracker/stories/e2e-${state.run}-1/${action}`, {});
    await cleanFailure(response.status(), await response.text());
  }
});

test("the tracker status check answers without calling Jira", async ({ request }) => {
  const response = await getAs(request, "editor", "/api/tracker/status");
  expect(response.status()).toBeLessThan(500);
});

test("Delivery is refused for an editor and a reviewer", async ({ request }) => {
  for (const role of ["editor", "reviewer"] as const) {
    const response = await getAs(request, role, "/api/tracker/delivery?preset=last-month&mode=worked");
    expect(response.status(), role).toBe(403);
  }
});
