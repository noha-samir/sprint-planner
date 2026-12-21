/** POST /api/tracker/stories/squads: roles, validation, the tracker answer, and no leaked error text. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  internalError,
  isolateRouteTest,
  rolesExcept,
  sessionFor,
  setSession,
  TEST_TRACKER_CREDENTIALS,
  testRegistry,
  type FakeTracker,
} from "@/test/routeTestUtils";
import { readAccessRegistry } from "@/lib/access/registry";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { getTracker, readSquadJiraConfig } from "@/lib/tracker";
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
  };
});

const tracker = getTracker() as unknown as FakeTracker;
const squadConfig = { ...defaultSquadJiraConfig(), subtaskSquadFieldId: "customfield_100", subtaskSquadOptionId: "7" };
const answer = { configured: true, otherSquadByKey: { "NOR-1": null, "NOR-2": "Squad B" } };
const post = (body: unknown) => POST(apiRequest("/api/tracker/stories/squads", { method: "POST", body }));

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(requireJiraApiCredentials).mockResolvedValue(TEST_TRACKER_CREDENTIALS);
  vi.mocked(readSquadJiraConfig).mockResolvedValue(squadConfig);
  tracker.stories.findOtherSquads.mockResolvedValue(answer);
});

describe("POST /api/tracker/stories/squads", () => {
  it.each([null, ...rolesExcept("editor", "em", "super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await post({ issueKeys: ["NOR-1"] }), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(tracker.stories.findOtherSquads).not.toHaveBeenCalled();
  });

  it("returns the other squad per story, read with this squad's Squad field", async () => {
    setSession(sessionFor("editor"));
    expect(await (await post({ issueKeys: ["NOR-1", "NOR-2"] })).json()).toEqual(answer);
    expect(tracker.stories.findOtherSquads).toHaveBeenCalledWith(TEST_TRACKER_CREDENTIALS, squadConfig, [
      "NOR-1",
      "NOR-2",
    ]);
  });

  it("answers 502 UPSTREAM when the tracker search gives no answer", async () => {
    setSession(sessionFor("editor"));
    tracker.stories.findOtherSquads.mockResolvedValue(null);
    await expectApiError(await post({ issueKeys: ["NOR-1"] }), 502, "UPSTREAM");
  });

  it("answers 400 VALIDATION for an empty list", async () => {
    setSession(sessionFor("editor"));
    const body = await expectApiError(await post({ issueKeys: [] }), 400, "VALIDATION");
    expect(body.error).toBe("Invalid squad check payload.");
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("editor"));
    tracker.stories.findOtherSquads.mockRejectedValue(internalError());
    await expectNoLeak(await post({ issueKeys: ["NOR-1"] }), "Could not read the Squad field from Jira");
  });
});
