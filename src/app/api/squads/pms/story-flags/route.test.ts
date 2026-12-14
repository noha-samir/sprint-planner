import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  HOME_SQUAD,
  internalError,
  isolateRouteTest,
  OTHER_SQUAD,
  sessionFor,
  setSession,
  testRegistry,
} from "@/test/routeTestUtils";
import { readAccessRegistry } from "@/lib/access/registry";
import { resolvePmStoryFlagsByIssueKeys } from "@/lib/tracker";
import { POST } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", () => ({ readAccessRegistry: vi.fn() }));
vi.mock("@/lib/tracker", () => ({ resolvePmStoryFlagsByIssueKeys: vi.fn() }));

const post = (body: unknown, squadId?: string) =>
  POST(apiRequest("/api/squads/pms/story-flags", { method: "POST", body, squadId }));

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(resolvePmStoryFlagsByIssueKeys).mockResolvedValue({ "NOR-1": true, "NOR-2": false } as never);
});

describe("POST /api/squads/pms/story-flags", () => {
  it("refuses a caller with no session", async () => {
    setSession(null);
    await expectApiError(await post({ issueKeys: ["NOR-1"] }), 401, "UNAUTHENTICATED");
  });

  it.each(["reviewer", "editor", "em", "super_admin"] as const)("flags PM stories for a %s (read access)", async (role) => {
    setSession(sessionFor(role));
    const res = await post({ issueKeys: ["NOR-1", "NOR-2"] });
    expect(await res.json()).toEqual({ flags: { "NOR-1": true, "NOR-2": false } });
    expect(resolvePmStoryFlagsByIssueKeys).toHaveBeenCalledWith(HOME_SQUAD, ["NOR-1", "NOR-2"]);
  });

  it("refuses a member who asks for another squad (403)", async () => {
    setSession(sessionFor("editor"));
    await expectApiError(await post({ issueKeys: [] }, OTHER_SQUAD), 403, "FORBIDDEN");
    expect(resolvePmStoryFlagsByIssueKeys).not.toHaveBeenCalled();
  });

  it.each([
    ["no list", {}],
    ["more than 500 keys", { issueKeys: Array.from({ length: 501 }, (_, i) => `NOR-${i}`) }],
    ["a key over 80 characters", { issueKeys: ["N".repeat(81)] }],
  ])("answers 400 VALIDATION for %s", async (_label, body) => {
    setSession(sessionFor("editor"));
    const res = await expectApiError(await post(body), 400, "VALIDATION");
    expect(res.error).toBe("Invalid refresh payload.");
    expect(resolvePmStoryFlagsByIssueKeys).not.toHaveBeenCalled();
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("editor"));
    vi.mocked(resolvePmStoryFlagsByIssueKeys).mockRejectedValue(internalError());
    await expectNoLeak(await post({ issueKeys: ["NOR-1"] }), "Failed to refresh PM story flags");
  });
});
