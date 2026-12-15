/** Route tests for GET/POST /api/capacity/jira-hours: squad members read; a refresh reads Jira once a minute at most. */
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
  TEST_TRACKER_CREDENTIALS,
  testRegistry,
  type FakeTracker,
} from "@/test/routeTestUtils";
import { readAccessRegistry } from "@/lib/access/registry";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { readSquadJiraHours, saveSquadJiraHours } from "@/lib/capacity/jiraHoursStore";
import { getTracker, JiraApiError, readSquadJiraConfig } from "@/lib/tracker";
import { defaultSquadJiraConfig } from "@/lib/tracker/shared";
import { GET, POST } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/registry")>()),
  readAccessRegistry: vi.fn(),
}));
vi.mock("@/lib/authz/sessionJiraCredentials", () => ({ requireJiraApiCredentials: vi.fn() }));
vi.mock("@/lib/capacity/jiraHoursStore", () => ({ readSquadJiraHours: vi.fn(), saveSquadJiraHours: vi.fn() }));
vi.mock("@/lib/tracker", async (importOriginal) => {
  const tracker = (await import("@/test/routeTestUtils")).createFakeTracker();
  return {
    ...(await importOriginal<typeof import("@/lib/tracker")>()),
    getTracker: () => tracker,
    readSquadJiraConfig: vi.fn(),
  };
});

const tracker = getTracker() as unknown as FakeTracker;
const config = defaultSquadJiraConfig();
const read = { hoursByAccount: { "acc-1": 12 }, unassignedHours: 2, subtaskCount: 5, truncated: false };
const saved = (ageMs: number) => ({ squadId: HOME_SQUAD, ...read, fetchedAt: new Date(Date.now() - ageMs).toISOString() });

const get = (squadId?: string) => GET(apiRequest("/api/capacity/jira-hours", { squadId }));
const refresh = (squadId?: string) => POST(apiRequest("/api/capacity/jira-hours", { method: "POST", squadId }));

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(requireJiraApiCredentials).mockResolvedValue(TEST_TRACKER_CREDENTIALS);
  vi.mocked(readSquadJiraConfig).mockResolvedValue(config);
  vi.mocked(readSquadJiraHours).mockResolvedValue([]);
  vi.mocked(saveSquadJiraHours).mockImplementation(async (hours) => ({ ...hours, fetchedAt: "2026-12-15T10:00:00.000Z" }));
  tracker.capacity.openSprintHours.mockResolvedValue(read);
});

describe("GET /api/capacity/jira-hours", () => {
  it("refuses no session and another squad", async () => {
    setSession(null);
    await expectApiError(await get(), 401, "UNAUTHENTICATED");
    setSession(sessionFor("reviewer"));
    await expectApiError(await get(OTHER_SQUAD), 403, "FORBIDDEN");
  });

  it.each(["reviewer", "editor", "em", "super_admin"] as const)("returns the saved read to a %s without calling Jira", async (role) => {
    setSession(sessionFor(role));
    vi.mocked(readSquadJiraHours).mockResolvedValue([saved(5_000)]);
    expect(await (await get()).json()).toMatchObject({ hours: { squadId: HOME_SQUAD, hoursByAccount: { "acc-1": 12 } } });
    expect(tracker.capacity.openSprintHours).not.toHaveBeenCalled();
  });

  it("answers hours: null before the first read", async () => {
    setSession(sessionFor("editor"));
    expect(await (await get()).json()).toEqual({ hours: null });
  });
});

describe("POST /api/capacity/jira-hours", () => {
  it("reads Jira with the caller's sign-in and saves the result", async () => {
    setSession(sessionFor("reviewer"));
    const body = await (await refresh()).json();
    expect(tracker.capacity.openSprintHours).toHaveBeenCalledWith(TEST_TRACKER_CREDENTIALS, config);
    expect(saveSquadJiraHours).toHaveBeenCalledWith({ squadId: HOME_SQUAD, ...read });
    expect(body).toMatchObject({ reused: false, hours: { subtaskCount: 5 } });
  });

  it("reuses a read from the last minute", async () => {
    setSession(sessionFor("em"));
    vi.mocked(readSquadJiraHours).mockResolvedValue([saved(10_000)]);
    expect(await (await refresh()).json()).toMatchObject({ reused: true });
    expect(tracker.capacity.openSprintHours).not.toHaveBeenCalled();
  });

  it("reads again when the saved read is older", async () => {
    setSession(sessionFor("em"));
    vi.mocked(readSquadJiraHours).mockResolvedValue([saved(120_000)]);
    expect(await (await refresh()).json()).toMatchObject({ reused: false });
    expect(tracker.capacity.openSprintHours).toHaveBeenCalledTimes(1);
  });

  it("passes on a setup message and hides internal errors", async () => {
    setSession(sessionFor("em"));
    tracker.capacity.openSprintHours.mockRejectedValue(new JiraApiError("Set the Jira project first.", 400));
    const body = await expectApiError(await refresh(), 400);
    expect(body.error).toBe("Set the Jira project first.");
    tracker.capacity.openSprintHours.mockRejectedValue(internalError());
    await expectNoLeak(await refresh(), "Could not read the open sprint from Jira.");
    expect(saveSquadJiraHours).not.toHaveBeenCalled();
  });

  it("refuses another squad", async () => {
    setSession(sessionFor("em"));
    await expectApiError(await refresh(OTHER_SQUAD), 403, "FORBIDDEN");
    expect(tracker.capacity.openSprintHours).not.toHaveBeenCalled();
  });
});
