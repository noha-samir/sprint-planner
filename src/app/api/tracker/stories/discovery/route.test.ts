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
import {
  getTracker,
  readSquadJiraConfig,
  resolveHoursForDiscoveredTask,
  resolveSquadEmAccountId,
  resolveSquadPmAccountIds,
} from "@/lib/tracker";
import { defaultSquadJiraConfig } from "@/lib/tracker/shared";
import { POST } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/registry")>()),
  readAccessRegistry: vi.fn(),
}));
vi.mock("@/lib/authz/sessionJiraCredentials", () => ({ requireJiraApiCredentials: vi.fn() }));
vi.mock("@/lib/tracker", async (importOriginal) => {
  const tracker = (await import("@/test/routeTestUtils")).createFakeTracker();
  return {
    ...(await importOriginal<typeof import("@/lib/tracker")>()),
    getTracker: () => tracker,
    readSquadJiraConfig: vi.fn(),
    resolveSquadEmAccountId: vi.fn(),
    resolveSquadPmAccountIds: vi.fn(),
    resolveHoursForDiscoveredTask: vi.fn(),
  };
});

const tracker = getTracker() as unknown as FakeTracker;
const squadConfig = defaultSquadJiraConfig();
const story = (key: string, assigneeAccountId: string | null) => ({
  key,
  summary: `Story ${key}`,
  storyLink: `https://north-example.atlassian.net/browse/${key}`,
  issueType: "Story",
  assigneeAccountId,
});
const post = (body?: unknown) => POST(apiRequest("/api/tracker/stories/discovery", { method: "POST", body }));

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(requireJiraApiCredentials).mockResolvedValue(TEST_TRACKER_CREDENTIALS);
  vi.mocked(readSquadJiraConfig).mockResolvedValue(squadConfig);
  vi.mocked(resolveSquadEmAccountId).mockResolvedValue("acc-em");
  vi.mocked(resolveSquadPmAccountIds).mockResolvedValue(["acc-pm"]);
  vi.mocked(resolveHoursForDiscoveredTask).mockReturnValue({ feHours: 0, beHours: 4 } as never);
  tracker.stories.discoverEmStories.mockResolvedValue({ stories: [story("NOR-5", "acc-em")], warning: null });
  tracker.stories.discoverStandaloneTasks.mockResolvedValue([story("NOR-5", "acc-em"), story("NOR-6", "acc-pm")]);
});

describe("POST /api/tracker/stories/discovery", () => {
  it.each([null, ...rolesExcept("editor", "em", "super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await post({}), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(tracker.stories.discoverEmStories).not.toHaveBeenCalled();
  });

  it("merges stories and standalone tasks without duplicates and flags EM / PM stories", async () => {
    setSession(sessionFor("em"));
    const res = await post({ existingIssueKeys: ["NOR-1"], existingStoryLinks: ["https://north-example.atlassian.net/browse/NOR-2"] });
    const body = (await res.json()) as { stories: Array<Record<string, unknown>>; truncated?: boolean };
    expect(body.stories.map((s) => [s.key, s.isEmStory, s.isPmStory, s.beHours])).toEqual([
      ["NOR-5", true, false, 4],
      ["NOR-6", false, true, 4],
    ]);
    // No import cap any more, so no "truncated" flag.
    expect(body).not.toHaveProperty("truncated");
    const existing = tracker.stories.discoverEmStories.mock.calls[0][2] as Set<string>;
    expect([...existing].sort()).toEqual(["NOR-1", "NOR-2"]);
    expect(tracker.stories.discoverEmStories).toHaveBeenCalledWith(TEST_TRACKER_CREDENTIALS, squadConfig, existing, "acc-em");
    expect(resolveSquadEmAccountId).toHaveBeenCalledWith(HOME_SQUAD);
  });

  it("treats a missing body as an empty request", async () => {
    setSession(sessionFor("editor"));
    const res = await post();
    expect(res.status).toBe(200);
  });

  it("takes a board of more than 500 stories, and answers 400 VALIDATION past 10,000 keys", async () => {
    setSession(sessionFor("editor"));
    const big = await post({ existingIssueKeys: Array.from({ length: 600 }, (_, i) => `NOR-${i}`) });
    expect(big.status).toBe(200);
    const body = await expectApiError(
      await post({ existingIssueKeys: Array.from({ length: 10_001 }, (_, i) => `NOR-${i}`) }),
      400,
      "VALIDATION",
    );
    expect(body.error).toBe("Invalid discover payload.");
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("editor"));
    tracker.stories.discoverStandaloneTasks.mockRejectedValue(internalError());
    await expectNoLeak(await post({}), "Failed to search Jira for squad stories");
  });
});

describe("POST /api/tracker/stories/discovery (body size)", () => {
  it("answers 413 for a body over 1 MB", async () => {
    setSession(sessionFor("em"));
    const req = oversizedRequest("/api/tracker/stories/discovery", "POST", 1024 * 1024 + 1);
    await expectApiError(await POST(req), 413);
  });
});
