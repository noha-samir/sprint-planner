/** Route tests for PUT /api/board/blocked-ack (the EM's "No" to "Make story Blocked?"). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  HOME_SQUAD,
  internalError,
  isolateRouteTest,
  rolesExcept,
  sessionFor,
  setSession,
  testRegistry,
} from "@/test/routeTestUtils";
import { readAccessRegistry } from "@/lib/access/registry";
import { saveBlockedAck } from "@/lib/storyUpdates/store";
import { PUT } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/registry")>()),
  readAccessRegistry: vi.fn(),
}));
vi.mock("@/lib/storyUpdates/store", () => ({ saveBlockedAck: vi.fn() }));

const put = (body: unknown) => PUT(apiRequest("/api/board/blocked-ack", { method: "PUT", body }));

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(saveBlockedAck).mockResolvedValue();
});

describe("PUT /api/board/blocked-ack", () => {
  it.each([null, ...rolesExcept("em", "super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await put({ taskId: "t1", subtaskKeys: ["ABC-2"] }), role ? 403 : 401);
    expect(saveBlockedAck).not.toHaveBeenCalled();
  });

  it.each(["em", "super_admin"] as const)("saves the answer for %s", async (role) => {
    setSession(sessionFor(role));
    expect(await (await put({ taskId: "t1", subtaskKeys: ["ABC-2"] })).json()).toEqual({
      taskId: "t1",
      subtaskKeys: ["ABC-2"],
    });
    expect(saveBlockedAck).toHaveBeenCalledWith(HOME_SQUAD, "t1", ["ABC-2"], sessionFor(role).user.email);
  });

  it("refuses a body without a story", async () => {
    setSession(sessionFor("em"));
    await expectApiError(await put({ subtaskKeys: [] }), 400, "VALIDATION");
  });

  it("never leaks an unexpected error", async () => {
    setSession(sessionFor("em"));
    vi.mocked(saveBlockedAck).mockRejectedValue(internalError());
    await expectNoLeak(await put({ taskId: "t1", subtaskKeys: [] }), "Could not save the answer.");
  });
});
