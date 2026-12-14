import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  GENERIC_ROUTE_MESSAGE,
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
import { toHistoryEntry, toHistoryListItem, writeSprintArchive } from "@/lib/history/archive";
import { GET, POST } from "./route";

const db = vi.hoisted(() => ({ sprintHistory: { findFirst: vi.fn(), findMany: vi.fn() } }));

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));
vi.mock("@/lib/access/registry", () => ({ readAccessRegistry: vi.fn() }));
vi.mock("@/lib/history/archive", () => ({
  toHistoryEntry: vi.fn(),
  toHistoryListItem: vi.fn(),
  writeSprintArchive: vi.fn(),
}));

const row = { id: "hist-1", squadId: HOME_SQUAD };
const item = { id: "hist-1", squadId: HOME_SQUAD, archivedAt: "2026-12-05T09:00:00.000Z" };

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  db.sprintHistory.findMany.mockResolvedValue([row]);
  db.sprintHistory.findFirst.mockResolvedValue(row);
  vi.mocked(toHistoryListItem).mockReturnValue(item as never);
  vi.mocked(toHistoryEntry).mockReturnValue({ ...item, tasks: [] } as never);
  vi.mocked(writeSprintArchive).mockResolvedValue({ item, alreadyArchived: false } as never);
});

describe("GET /api/history", () => {
  it("refuses a caller with no session", async () => {
    setSession(null);
    await expectApiError(await GET(apiRequest("/api/history")), 401, "UNAUTHENTICATED");
    expect(db.sprintHistory.findMany).not.toHaveBeenCalled();
  });

  it.each(["reviewer", "editor", "em", "super_admin"] as const)("lists the squad's archives for a %s", async (role) => {
    setSession(sessionFor(role));
    const res = await GET(apiRequest("/api/history"));
    expect(await res.json()).toEqual({ items: [item] });
    expect(db.sprintHistory.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { squadId: HOME_SQUAD } }));
  });

  it("returns one archive, scoped to the squad", async () => {
    setSession(sessionFor("reviewer"));
    const res = await GET(apiRequest("/api/history?id=hist-1"));
    expect(await res.json()).toEqual({ item: { ...item, tasks: [] } });
    expect(db.sprintHistory.findFirst).toHaveBeenCalledWith({ where: { id: "hist-1", squadId: HOME_SQUAD } });
  });

  it("answers 404 for an archive that is not on the squad", async () => {
    setSession(sessionFor("reviewer"));
    db.sprintHistory.findFirst.mockResolvedValue(null);
    await expectApiError(await GET(apiRequest("/api/history?id=hist-9")), 404, "NOT_FOUND");
  });

  it("refuses a member when ?squadId names a squad outside the session (403)", async () => {
    setSession(sessionFor("reviewer"));
    await expectApiError(await GET(apiRequest(`/api/history?squadId=${OTHER_SQUAD}`)), 403, "FORBIDDEN");
    expect(db.sprintHistory.findMany).not.toHaveBeenCalled();
  });

  it("lets a super admin read another squad by ?squadId or the x-squad-id header", async () => {
    setSession(sessionFor("super_admin"));
    await GET(apiRequest(`/api/history?squadId=${OTHER_SQUAD}`));
    expect(db.sprintHistory.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { squadId: OTHER_SQUAD } }));
    await GET(apiRequest("/api/history", { squadId: OTHER_SQUAD }));
    expect(db.sprintHistory.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { squadId: OTHER_SQUAD } }));
  });

  it("hides internal error text behind the generic message", async () => {
    setSession(sessionFor("reviewer"));
    db.sprintHistory.findMany.mockRejectedValue(internalError());
    await expectNoLeak(await GET(apiRequest("/api/history")), GENERIC_ROUTE_MESSAGE);
  });
});

describe("POST /api/history", () => {
  const archive = { tasks: [], resources: [], config: { sprintStartDate: "2026-11-22" } };
  const post = (body: unknown, squadId?: string) => POST(apiRequest("/api/history", { method: "POST", body, squadId }));

  it.each([null, ...rolesExcept("em", "super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await post(archive), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(writeSprintArchive).not.toHaveBeenCalled();
  });

  it("archives the EM's sprint", async () => {
    setSession(sessionFor("em"));
    const res = await post(archive);
    expect(await res.json()).toEqual({ ok: true, item });
    expect(writeSprintArchive).toHaveBeenCalledWith(db, HOME_SQUAD, archive);
  });

  it("says when the sprint was already archived", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(writeSprintArchive).mockResolvedValue({ item, alreadyArchived: true } as never);
    const res = await post(archive, OTHER_SQUAD);
    expect(await res.json()).toEqual({ ok: true, item, alreadyArchived: true });
    expect(vi.mocked(writeSprintArchive).mock.calls[0][1]).toBe(OTHER_SQUAD);
  });

  it("answers 400 VALIDATION without a config", async () => {
    setSession(sessionFor("em"));
    const body = await expectApiError(await post({ tasks: [] }), 400, "VALIDATION");
    expect(body.error).toBe("Invalid history payload.");
    expect(body.fields).toEqual(["config"]);
  });

  it("answers 413 for a body over the 4 MB limit", async () => {
    setSession(sessionFor("em"));
    await expectApiError(await POST(oversizedRequest("/api/history", "POST", 4 * 1024 * 1024 + 1)), 413);
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("em"));
    vi.mocked(writeSprintArchive).mockRejectedValue(internalError());
    await expectNoLeak(await post(archive), "Could not archive the sprint.");
  });
});
