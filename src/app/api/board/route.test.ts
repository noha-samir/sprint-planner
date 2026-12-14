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
  revokedSession,
  rolesExcept,
  sessionFor,
  setSession,
  testRegistry,
} from "@/test/routeTestUtils";
import { readAccessRegistry } from "@/lib/access/registry";
import {
  readSquadBoardVersion,
  readSquadPlannerState,
  StalePlannerWriteError,
  writeSquadPlannerState,
} from "@/lib/authz/squadStorage";
import { GET, POST, PUT } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", () => ({ readAccessRegistry: vi.fn() }));
vi.mock("@/lib/authz/squadStorage", async () => {
  const { StalePlannerWriteError } = await import("@/lib/authz/squadStorage/writeOptions");
  return {
    StalePlannerWriteError,
    readSquadBoardVersion: vi.fn(),
    readSquadPlannerState: vi.fn(),
    writeSquadPlannerState: vi.fn(),
  };
});

const BOARD_UPDATED_AT = "2026-12-01T09:00:00.000Z";
const board = { tasks: [], resources: [], config: { sprintStartDate: "2026-12-06" }, updatedAt: BOARD_UPDATED_AT };

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(readSquadPlannerState).mockResolvedValue(board as never);
  vi.mocked(readSquadBoardVersion).mockResolvedValue(BOARD_UPDATED_AT);
  vi.mocked(writeSquadPlannerState).mockResolvedValue({ updatedAt: "2026-12-01T10:00:00.000Z", keptResources: [] } as never);
});

describe("GET /api/board", () => {
  it("refuses a caller with no session (403, not 401)", async () => {
    setSession(null);
    await expectApiError(await GET(apiRequest("/api/board")), 403, "FORBIDDEN");
    expect(readSquadPlannerState).not.toHaveBeenCalled();
  });

  it("refuses a revoked session", async () => {
    setSession(revokedSession("em"));
    await expectApiError(await GET(apiRequest("/api/board")), 403, "FORBIDDEN");
  });

  it.each(["reviewer", "editor", "em", "super_admin"] as const)("lets a %s read their squad's board", async (role) => {
    setSession(sessionFor(role));
    const res = await GET(apiRequest("/api/board", { squadId: HOME_SQUAD }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(board);
    expect(readSquadPlannerState).toHaveBeenCalledWith(HOME_SQUAD);
    expect(res.headers.get("ETag")).toBe(`W/"${HOME_SQUAD}:${BOARD_UPDATED_AT}"`);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("never reads another squad for a member: asking for south returns the signed-in squad", async () => {
    // Current behaviour: the request is not refused; it falls back to the session's squad.
    setSession(sessionFor("reviewer"));
    const res = await GET(apiRequest("/api/board", { squadId: OTHER_SQUAD }));
    expect(res.status).toBe(200);
    expect(readSquadPlannerState).toHaveBeenCalledWith(HOME_SQUAD);
    expect(readSquadPlannerState).not.toHaveBeenCalledWith(OTHER_SQUAD);
  });

  it("lets a super admin open another squad by x-squad-id or ?squadId", async () => {
    setSession(sessionFor("super_admin"));
    await GET(apiRequest("/api/board", { squadId: OTHER_SQUAD }));
    expect(readSquadPlannerState).toHaveBeenLastCalledWith(OTHER_SQUAD);
    await GET(apiRequest("/api/board?squadId=east"));
    expect(readSquadPlannerState).toHaveBeenLastCalledWith("east");
  });

  it("falls back to the super admin's own squad for a squad that is not in Access", async () => {
    setSession(sessionFor("super_admin"));
    await GET(apiRequest("/api/board", { squadId: "west" }));
    expect(readSquadPlannerState).toHaveBeenCalledWith(HOME_SQUAD);
  });

  it("answers 304 without loading the board when If-None-Match matches the version", async () => {
    setSession(sessionFor("editor"));
    const res = await GET(
      apiRequest("/api/board", { headers: { "if-none-match": `W/"${HOME_SQUAD}:${BOARD_UPDATED_AT}"` } }),
    );
    expect(res.status).toBe(304);
    expect(res.headers.get("ETag")).toBe(`W/"${HOME_SQUAD}:${BOARD_UPDATED_AT}"`);
    expect(readSquadBoardVersion).toHaveBeenCalledWith(HOME_SQUAD);
    expect(readSquadPlannerState).not.toHaveBeenCalled();
  });

  it("returns the full board when If-None-Match is an older version", async () => {
    setSession(sessionFor("editor"));
    const res = await GET(apiRequest("/api/board", { headers: { "if-none-match": `W/"${HOME_SQUAD}:old"` } }));
    expect(res.status).toBe(200);
    expect(readSquadPlannerState).toHaveBeenCalledWith(HOME_SQUAD);
  });

  it("uses an 'empty' ETag for a squad with no saved board", async () => {
    setSession(sessionFor("editor"));
    vi.mocked(readSquadPlannerState).mockResolvedValue({ tasks: [] } as never);
    vi.mocked(readSquadBoardVersion).mockResolvedValue(null);
    const first = await GET(apiRequest("/api/board"));
    expect(first.headers.get("ETag")).toBe(`W/"${HOME_SQUAD}:empty"`);
    const second = await GET(apiRequest("/api/board", { headers: { "if-none-match": `W/"${HOME_SQUAD}:empty"` } }));
    expect(second.status).toBe(304);
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("editor"));
    vi.mocked(readSquadPlannerState).mockRejectedValue(internalError());
    await expectNoLeak(await GET(apiRequest("/api/board")), "Failed to load planner state");
  });
});

describe("PUT /api/board", () => {
  const put = (body: unknown, squadId?: string) => PUT(apiRequest("/api/board", { method: "PUT", body, squadId }));

  it("is the same handler as POST", () => {
    expect(PUT).toBe(POST);
  });

  it("refuses a caller with no session", async () => {
    setSession(null);
    await expectApiError(await put({ tasks: [] }), 403, "FORBIDDEN");
    expect(writeSquadPlannerState).not.toHaveBeenCalled();
  });

  it.each(rolesExcept("editor", "em", "super_admin"))("refuses a %s", async (role) => {
    setSession(sessionFor(role));
    await expectApiError(await put({ tasks: [] }), 403, "FORBIDDEN");
    expect(writeSquadPlannerState).not.toHaveBeenCalled();
  });

  it.each([
    ["editor", "editor"],
    ["em", "em"],
    ["super_admin", undefined],
  ] as const)("lets a %s save, with the matching sprint guard", async (role, guard) => {
    setSession(sessionFor(role));
    const res = await put({ tasks: [], baseUpdatedAt: BOARD_UPDATED_AT });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, updatedAt: "2026-12-01T10:00:00.000Z", keptResources: [] });
    expect(writeSquadPlannerState).toHaveBeenCalledWith(
      HOME_SQUAD,
      expect.objectContaining({ tasks: [], updatedAt: expect.any(String) }),
      { baseUpdatedAt: BOARD_UPDATED_AT, guardSprintLifecycle: guard },
    );
  });

  it("strips baseUpdatedAt from the saved payload and passes null when the client has none", async () => {
    setSession(sessionFor("editor"));
    await put({ tasks: [], baseUpdatedAt: BOARD_UPDATED_AT });
    const payload = vi.mocked(writeSquadPlannerState).mock.calls[0][1] as Record<string, unknown>;
    expect(payload).not.toHaveProperty("baseUpdatedAt");
    await put({ tasks: [] });
    expect(vi.mocked(writeSquadPlannerState).mock.calls[1][2]).toMatchObject({ baseUpdatedAt: null });
  });

  it("never writes another squad for a member: x-squad-id south saves the signed-in squad", async () => {
    // Current behaviour (see report): a member's write for a squad outside the session is not refused
    // but retargeted to the session's squad. The baseUpdatedAt check is what stops a stale overwrite.
    setSession(sessionFor("editor"));
    const res = await put({ tasks: [], baseUpdatedAt: BOARD_UPDATED_AT }, OTHER_SQUAD);
    expect(res.status).toBe(200);
    expect(writeSquadPlannerState).toHaveBeenCalledWith(HOME_SQUAD, expect.anything(), expect.anything());
  });

  it("lets a super admin save another squad", async () => {
    setSession(sessionFor("super_admin"));
    await put({ tasks: [] }, OTHER_SQUAD);
    expect(writeSquadPlannerState).toHaveBeenCalledWith(OTHER_SQUAD, expect.anything(), expect.anything());
  });

  it("answers 400 VALIDATION with field names for a bad body", async () => {
    setSession(sessionFor("editor"));
    const body = await expectApiError(await put({ tasks: "not-a-list" }), 400, "VALIDATION");
    expect(body.error).toBe("Invalid planner state payload.");
    expect(body.fields).toEqual(["tasks"]);
    expect(writeSquadPlannerState).not.toHaveBeenCalled();
  });

  it("answers 400 for a body that is not JSON", async () => {
    setSession(sessionFor("editor"));
    const res = await PUT(apiRequest("/api/board", { method: "PUT", rawBody: "{not json" }));
    const body = await expectApiError(res, 400, "BAD_REQUEST");
    expect(body.error).toBe("Invalid JSON body.");
  });

  it("answers 413 for a body over the 4 MB board limit", async () => {
    setSession(sessionFor("editor"));
    const res = await PUT(oversizedRequest("/api/board", "PUT", 4 * 1024 * 1024 + 1));
    await expectApiError(res, 413, "PAYLOAD_TOO_LARGE");
    expect(writeSquadPlannerState).not.toHaveBeenCalled();
  });

  it("answers 409 STALE_WRITE with the server version when the board moved on", async () => {
    setSession(sessionFor("editor"));
    vi.mocked(writeSquadPlannerState).mockRejectedValue(new StalePlannerWriteError("2026-12-01T11:00:00.000Z"));
    const body = await expectApiError(await put({ tasks: [], baseUpdatedAt: BOARD_UPDATED_AT }), 409, "STALE_WRITE");
    expect(body.serverUpdatedAt).toBe("2026-12-01T11:00:00.000Z");
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("editor"));
    vi.mocked(writeSquadPlannerState).mockRejectedValue(internalError());
    await expectNoLeak(await put({ tasks: [] }), "Failed to save planner state");
  });
});
