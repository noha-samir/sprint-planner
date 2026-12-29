/** Route tests for the Updates log: GET and POST /api/board/story-updates, DELETE /api/board/story-updates/[id]. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ALL_ROLES,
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
import { PublicError } from "@/lib/http/publicError";
import { addStoryUpdate, hideStoryUpdate, listStoryUpdates } from "@/lib/storyUpdates/store";
import { GET, POST } from "./route";
import { DELETE } from "./[id]/route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/registry")>()),
  readAccessRegistry: vi.fn(),
}));
vi.mock("@/lib/storyUpdates/store", () => ({
  listStoryUpdates: vi.fn(),
  addStoryUpdate: vi.fn(),
  hideStoryUpdate: vi.fn(),
}));

const row = {
  id: "u1",
  taskId: "t1",
  text: "Waiting on the API",
  authorEmail: "reviewer@example.com",
  authorName: "Dev A",
  createdAt: "2026-12-28T09:00:00.000Z",
};
const list = () => GET(apiRequest("/api/board/story-updates"));
const add = (body: unknown, squadId?: string) =>
  POST(apiRequest("/api/board/story-updates", { method: "POST", body, squadId }));
const remove = (id: string) =>
  DELETE(apiRequest(`/api/board/story-updates/${id}`, { method: "DELETE" }), { params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(listStoryUpdates).mockResolvedValue({ updates: [row], blockedAcks: { t1: ["ABC-2"] } });
  vi.mocked(addStoryUpdate).mockResolvedValue(row);
  vi.mocked(hideStoryUpdate).mockResolvedValue();
});

describe("GET /api/board/story-updates", () => {
  it("asks to sign in first", async () => {
    setSession(null);
    await expectApiError(await list(), 401, "UNAUTHENTICATED");
    expect(listStoryUpdates).not.toHaveBeenCalled();
  });

  it.each(ALL_ROLES)("lists the squad's updates for %s", async (role) => {
    setSession(sessionFor(role));
    expect(await (await list()).json()).toEqual({ updates: [row], blockedAcks: { t1: ["ABC-2"] } });
    expect(listStoryUpdates).toHaveBeenCalledWith(HOME_SQUAD);
  });

  it("never leaks an unexpected error", async () => {
    setSession(sessionFor("em"));
    vi.mocked(listStoryUpdates).mockRejectedValue(internalError());
    await expectNoLeak(await list(), "Could not load the updates.");
  });
});

describe("POST /api/board/story-updates", () => {
  it.each(ALL_ROLES)("lets %s add an update, as themselves", async (role) => {
    setSession(sessionFor(role));
    expect(await (await add({ taskId: "t1", text: "Waiting on the API" })).json()).toEqual({ update: row });
    expect(addStoryUpdate).toHaveBeenCalledWith(HOME_SQUAD, "t1", "Waiting on the API", sessionFor(role).user.email);
  });

  it("refuses another squad", async () => {
    setSession(sessionFor("reviewer"));
    await expectApiError(await add({ taskId: "t1", text: "Hi" }, OTHER_SQUAD), 403, "FORBIDDEN");
    expect(addStoryUpdate).not.toHaveBeenCalled();
  });

  it("refuses a missing story id or a far too long text", async () => {
    setSession(sessionFor("editor"));
    await expectApiError(await add({ text: "Hi" }), 400, "VALIDATION");
    await expectApiError(await add({ taskId: "t1", text: "x".repeat(600) }), 400, "VALIDATION");
    expect(addStoryUpdate).not.toHaveBeenCalled();
  });

  it("passes on the store's message (empty, over 280, story gone)", async () => {
    setSession(sessionFor("editor"));
    vi.mocked(addStoryUpdate).mockRejectedValue(new PublicError("Keep it to 280 characters.", 400));
    const body = await expectApiError(await add({ taskId: "t1", text: "x".repeat(281) }), 400);
    expect(body.error).toBe("Keep it to 280 characters.");
  });
});

describe("DELETE /api/board/story-updates/[id]", () => {
  it("lets the EM and a super admin delete anyone's update", async () => {
    for (const role of ["em", "super_admin"] as const) {
      setSession(sessionFor(role));
      expect((await remove("u1")).status).toBe(200);
      expect(hideStoryUpdate).toHaveBeenLastCalledWith(HOME_SQUAD, "u1", sessionFor(role).user.email, true);
    }
  });

  it("lets an editor or reviewer delete only their own (the store checks the writer)", async () => {
    setSession(sessionFor("reviewer"));
    expect((await remove("u1")).status).toBe(200);
    expect(hideStoryUpdate).toHaveBeenCalledWith(HOME_SQUAD, "u1", "reviewer@example.com", false);
    vi.mocked(hideStoryUpdate).mockRejectedValue(
      new PublicError("Only the writer, the squad's EM or a super admin can delete this update.", 403),
    );
    setSession(sessionFor("editor"));
    await expectApiError(await remove("u1"), 403);
  });

  it("asks to sign in first", async () => {
    setSession(null);
    await expectApiError(await remove("u1"), 401, "UNAUTHENTICATED");
    expect(hideStoryUpdate).not.toHaveBeenCalled();
  });
});
