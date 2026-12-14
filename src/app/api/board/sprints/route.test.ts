import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  HOME_SQUAD,
  internalError,
  isolateRouteTest,
  OTHER_SQUAD,
  oversizedRequest,
  rolesExcept,
  sessionFor,
  setSession,
  testRegistry,
} from "@/test/routeTestUtils";
import { readAccessRegistry } from "@/lib/access/registry";
import { StalePlannerWriteError, writeSquadPlannerState } from "@/lib/authz/squadStorage";
import { writeSprintArchive } from "@/lib/history/archive";
import { POST } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", () => ({ readAccessRegistry: vi.fn() }));
vi.mock("@/lib/history/archive", () => ({ writeSprintArchive: vi.fn() }));
vi.mock("@/lib/authz/squadStorage", async () => {
  const { StalePlannerWriteError } = await import("@/lib/authz/squadStorage/writeOptions");
  return { StalePlannerWriteError, writeSquadPlannerState: vi.fn() };
});

const BASE = "2026-12-01T09:00:00.000Z";
const archiveItem = { id: "hist-1", squadId: HOME_SQUAD, archivedAt: "2026-12-05T09:00:00.000Z" };
const fakeTx = { marker: "transaction" };
const validBody = () => ({
  archive: { tasks: [], resources: [], config: { sprintStartDate: "2026-11-22" } },
  board: { tasks: [], resources: [], config: { sprintStartDate: "2026-12-06" }, baseUpdatedAt: BASE },
});
const post = (body: unknown, squadId?: string) =>
  POST(apiRequest("/api/board/sprints", { method: "POST", body, squadId }));

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(writeSprintArchive).mockResolvedValue({ item: archiveItem, alreadyArchived: false } as never);
  // Run the route's in-transaction callback the way the real store does.
  vi.mocked(writeSquadPlannerState).mockImplementation(async (_squadId, _payload, options) => {
    await options?.inTransaction?.(fakeTx as never);
    return { updatedAt: "2026-12-05T09:00:01.000Z", keptResources: [] } as never;
  });
});

describe("POST /api/board/sprints", () => {
  it("refuses a caller with no session", async () => {
    setSession(null);
    await expectApiError(await post(validBody()), 403, "FORBIDDEN");
  });

  it.each(rolesExcept("em", "super_admin"))("refuses a %s (only the EM or a super admin starts a sprint)", async (role) => {
    setSession(sessionFor(role));
    await expectApiError(await post(validBody()), 403, "FORBIDDEN");
    expect(writeSquadPlannerState).not.toHaveBeenCalled();
    expect(writeSprintArchive).not.toHaveBeenCalled();
  });

  it("archives and saves in one transaction for the squad's EM", async () => {
    setSession(sessionFor("em"));
    const res = await post(validBody());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      updatedAt: "2026-12-05T09:00:01.000Z",
      keptResources: [],
      archive: archiveItem,
    });
    const [squadId, payload, options] = vi.mocked(writeSquadPlannerState).mock.calls[0];
    expect(squadId).toBe(HOME_SQUAD);
    expect(payload).not.toHaveProperty("baseUpdatedAt");
    expect(payload).toMatchObject({ config: { sprintStartDate: "2026-12-06" }, updatedAt: expect.any(String) });
    expect(options).toMatchObject({ baseUpdatedAt: BASE, guardSprintLifecycle: "em" });
    expect(writeSprintArchive).toHaveBeenCalledWith(fakeTx, HOME_SQUAD, {
      tasks: [],
      resources: [],
      config: { sprintStartDate: "2026-11-22" },
    });
  });

  it("does not apply the EM sprint guard to a super admin, and follows x-squad-id", async () => {
    setSession(sessionFor("super_admin"));
    await post(validBody(), OTHER_SQUAD);
    const [squadId, , options] = vi.mocked(writeSquadPlannerState).mock.calls[0];
    expect(squadId).toBe(OTHER_SQUAD);
    expect(options?.guardSprintLifecycle).toBeUndefined();
  });

  it("starts the sprint on the EM's own squad when the header names another squad", async () => {
    // Current behaviour: a member's request for another squad is retargeted to the session's squad.
    setSession(sessionFor("em"));
    await post(validBody(), OTHER_SQUAD);
    expect(vi.mocked(writeSquadPlannerState).mock.calls[0][0]).toBe(HOME_SQUAD);
  });

  it("answers 400 when no squad can be resolved", async () => {
    setSession(sessionFor("super_admin", { squadId: null }));
    vi.mocked(readAccessRegistry).mockResolvedValue({ squads: [], users: [], squadAccounts: [] });
    const body = await expectApiError(await post(validBody()), 400, "BAD_REQUEST");
    expect(body.error).toBe("Squad is required.");
  });

  it.each([
    ["no archive", { board: {} }],
    ["archive without config", { archive: { tasks: [] }, board: {} }],
    ["a bad board", { archive: { config: {} }, board: { tasks: "x" } }],
  ])("answers 400 VALIDATION for %s", async (_label, body) => {
    setSession(sessionFor("em"));
    const res = await expectApiError(await post(body), 400, "VALIDATION");
    expect(res.error).toBe("Invalid new sprint payload.");
    expect(writeSquadPlannerState).not.toHaveBeenCalled();
  });

  it("answers 413 for a body over the 4 MB limit", async () => {
    setSession(sessionFor("em"));
    await expectApiError(await POST(oversizedRequest("/api/board/sprints", "POST", 4 * 1024 * 1024 + 1)), 413);
  });

  it("answers 409 STALE_WRITE when the board moved on (nothing archived)", async () => {
    setSession(sessionFor("em"));
    vi.mocked(writeSquadPlannerState).mockRejectedValue(new StalePlannerWriteError("2026-12-04T00:00:00.000Z"));
    const body = await expectApiError(await post(validBody()), 409, "STALE_WRITE");
    expect(body.serverUpdatedAt).toBe("2026-12-04T00:00:00.000Z");
    expect(writeSprintArchive).not.toHaveBeenCalled();
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("em"));
    vi.mocked(writeSprintArchive).mockRejectedValue(internalError());
    await expectNoLeak(await post(validBody()), "Could not start the new sprint.");
  });
});
