import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  internalError,
  isolateRouteTest,
  oversizedRequest,
  rolesExcept,
  sessionFor,
  setSession,
  TEST_TRACKER_CREDENTIALS,
  testRegistry,
  type FakeTracker,
} from "@/test/routeTestUtils";
import { readAccessRegistry } from "@/lib/access/registry";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { getTracker, JiraApiError } from "@/lib/tracker";
import { DELETE, PUT } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/registry")>()),
  readAccessRegistry: vi.fn(),
}));
vi.mock("@/lib/authz/sessionJiraCredentials", () => ({ requireJiraApiCredentials: vi.fn() }));
vi.mock("@/lib/tracker", async (importOriginal) => {
  const tracker = (await import("@/test/routeTestUtils")).createFakeTracker();
  return { ...(await importOriginal<typeof import("@/lib/tracker")>()), getTracker: () => tracker };
});

const tracker = getTracker() as unknown as FakeTracker;
const params = (issueKey: string, commentId: string) => ({ params: Promise.resolve({ issueKey, commentId }) });
const path = "/api/tracker/issues/NOR-1/comments/10001";

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(requireJiraApiCredentials).mockResolvedValue(TEST_TRACKER_CREDENTIALS);
  tracker.comments.update.mockResolvedValue({ id: "10001", body: "Edited" });
  tracker.comments.remove.mockResolvedValue(undefined);
});

describe("PUT /api/tracker/issues/[issueKey]/comments/[commentId]", () => {
  const put = (body: unknown, key = "NOR-1", id = "10001") =>
    PUT(apiRequest(path, { method: "PUT", body }), params(key, id));

  it.each([null, ...rolesExcept("editor", "em", "super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await put({ text: "Edited" }), 403, "FORBIDDEN");
    expect(tracker.comments.update).not.toHaveBeenCalled();
  });

  it("edits the comment as the signed-in user", async () => {
    setSession(sessionFor("em"));
    const res = await put({ text: "Edited" });
    expect(await res.json()).toEqual({ comment: { id: "10001", body: "Edited" } });
    expect(tracker.comments.update).toHaveBeenCalledWith(TEST_TRACKER_CREDENTIALS, "NOR-1", "10001", { text: "Edited", mentions: [] });
  });

  it.each([
    ["a comment id that is not a number", "NOR-1", "abc"],
    ["a bad issue key", "nope", "10001"],
  ])("answers 400 for %s", async (_label, key, id) => {
    setSession(sessionFor("em"));
    const body = await expectApiError(await put({ text: "Edited" }, key, id), 400);
    expect(body.error).toBe("A valid Jira issue key and comment id are required.");
  });

  it("answers 400 VALIDATION for text over 5000 characters", async () => {
    setSession(sessionFor("em"));
    await expectApiError(await put({ text: "x".repeat(5001) }), 400, "VALIDATION");
  });

  it("answers 400, not 413, for a body over 256 KB (the size error is folded into validation)", async () => {
    // Current behaviour: readJsonBody(...).catch(() => null) turns the 413 into a validation error.
    setSession(sessionFor("em"));
    await expectApiError(await PUT(oversizedRequest(path, "PUT", 256 * 1024 + 1), params("NOR-1", "10001")), 400, "VALIDATION");
  });

  it("passes on Jira refusing someone else's comment, and hides anything else", async () => {
    setSession(sessionFor("editor"));
    tracker.comments.update.mockRejectedValueOnce(new JiraApiError("Jira rejected the request. Check your API token and permissions.", 403));
    await expectApiError(await put({ text: "Edited" }), 403);
    tracker.comments.update.mockRejectedValueOnce(internalError());
    await expectNoLeak(await put({ text: "Edited" }), "Failed to update the Jira comment.");
  });
});

describe("DELETE /api/tracker/issues/[issueKey]/comments/[commentId]", () => {
  const del = (key = "NOR-1", id = "10001") => DELETE(apiRequest(path, { method: "DELETE" }), params(key, id));

  it.each([null, ...rolesExcept("editor", "em", "super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await del(), 403, "FORBIDDEN");
    expect(tracker.comments.remove).not.toHaveBeenCalled();
  });

  it("deletes the comment", async () => {
    setSession(sessionFor("editor"));
    expect(await (await del()).json()).toEqual({ ok: true });
    expect(tracker.comments.remove).toHaveBeenCalledWith(TEST_TRACKER_CREDENTIALS, "NOR-1", "10001");
  });

  it("answers 400 for a bad comment id", async () => {
    setSession(sessionFor("editor"));
    await expectApiError(await del("NOR-1", "1; DROP"), 400);
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("editor"));
    tracker.comments.remove.mockRejectedValue(internalError());
    await expectNoLeak(await del(), "Failed to delete the Jira comment.");
  });
});
