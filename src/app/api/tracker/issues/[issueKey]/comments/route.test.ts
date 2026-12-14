import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  HOME_SQUAD,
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
import { GET, POST } from "./route";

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
const params = (issueKey: string) => ({ params: Promise.resolve({ issueKey }) });
const comments = { comments: [{ id: "10001", body: "Looks good" }], total: 1 };

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(requireJiraApiCredentials).mockResolvedValue(TEST_TRACKER_CREDENTIALS);
  tracker.comments.list.mockResolvedValue(comments);
  tracker.comments.add.mockResolvedValue({ id: "10002", body: "New" });
});

describe("GET /api/tracker/issues/[issueKey]/comments", () => {
  it("refuses a caller with no session", async () => {
    setSession(null);
    await expectApiError(await GET(apiRequest("/api/tracker/issues/NOR-1/comments"), params("NOR-1")), 401, "UNAUTHENTICATED");
    expect(tracker.comments.list).not.toHaveBeenCalled();
  });

  it.each(["reviewer", "editor", "em", "super_admin"] as const)("lists comments for a %s with their own token", async (role) => {
    setSession(sessionFor(role));
    const res = await GET(apiRequest("/api/tracker/issues/nor-1/comments"), params("nor-1"));
    expect(await res.json()).toEqual(comments);
    expect(requireJiraApiCredentials).toHaveBeenCalledWith(HOME_SQUAD, `${role.replace("_", "-")}@example.com`);
    expect(tracker.comments.list).toHaveBeenCalledWith(TEST_TRACKER_CREDENTIALS, "NOR-1", `acc-${role}`);
  });

  it("answers 400 for a malformed issue key", async () => {
    setSession(sessionFor("reviewer"));
    const body = await expectApiError(await GET(apiRequest("/api/tracker/issues/x/comments"), params("not a key")), 400);
    expect(body.error).toBe("A valid Jira issue key is required.");
  });

  it("passes on the tracker's safe message, and hides anything else", async () => {
    setSession(sessionFor("reviewer"));
    tracker.comments.list.mockRejectedValueOnce(new JiraApiError("Jira issue was not found.", 404));
    const notFound = await expectApiError(await GET(apiRequest("/api/tracker/issues/NOR-1/comments"), params("NOR-1")), 404);
    expect(notFound.error).toBe("Jira issue was not found.");

    tracker.comments.list.mockRejectedValueOnce(internalError());
    await expectNoLeak(await GET(apiRequest("/api/tracker/issues/NOR-1/comments"), params("NOR-1")), "Failed to load Jira comments.");
  });
});

describe("POST /api/tracker/issues/[issueKey]/comments", () => {
  const post = (body: unknown, key = "NOR-1") =>
    POST(apiRequest(`/api/tracker/issues/${key}/comments`, { method: "POST", body }), params(key));

  it.each([null, ...rolesExcept("editor", "em", "super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await post({ text: "Hello" }), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(tracker.comments.add).not.toHaveBeenCalled();
  });

  it("adds the comment as the signed-in editor", async () => {
    setSession(sessionFor("editor"));
    const res = await post({ text: "  Hello  ", mentions: [{ accountId: "acc-2", displayName: "Dev Two" }] });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ comment: { id: "10002", body: "New" } });
    expect(tracker.comments.add).toHaveBeenCalledWith(TEST_TRACKER_CREDENTIALS, "NOR-1", {
      text: "Hello",
      mentions: [{ accountId: "acc-2", displayName: "Dev Two" }],
    });
  });

  it.each([
    ["empty text", { text: "   " }],
    ["no body", undefined],
  ])("answers 400 VALIDATION for %s", async (_label, body) => {
    setSession(sessionFor("editor"));
    const res = await expectApiError(await post(body), 400, "VALIDATION");
    expect(res.error).toBe("Comment text is required (max 5000 characters).");
  });

  it("answers 400 for a malformed issue key before reading the body", async () => {
    setSession(sessionFor("editor"));
    await expectApiError(await post({ text: "Hi" }, "../../rest"), 400);
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("editor"));
    tracker.comments.add.mockRejectedValue(internalError());
    await expectNoLeak(await post({ text: "Hi" }), "Failed to add the Jira comment.");
  });
});

describe("POST /api/tracker/issues/[issueKey]/comments (body size)", () => {
  it("answers 413 for a body over 256 KB", async () => {
    setSession(sessionFor("em"));
    const req = oversizedRequest("/api/tracker/issues/NOR-1/comments", "POST", 256 * 1024 + 1);
    await expectApiError(await POST(req, params("NOR-1")), 413);
    expect(tracker.comments.add).not.toHaveBeenCalled();
  });
});
