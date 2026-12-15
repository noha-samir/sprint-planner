/** Route tests for PUT /api/access/level: super admin for anyone, an EM only for their own squad's people. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  internalError,
  isolateRouteTest,
  sessionFor,
  setSession,
  testRegistry,
} from "@/test/routeTestUtils";
import { readAccessRegistry, setUserLevel } from "@/lib/access/registry";
import { PUT } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/registry")>()),
  readAccessRegistry: vi.fn(),
  setUserLevel: vi.fn(),
}));

const registry = () => {
  const value = testRegistry();
  value.users.push(
    { email: "dev.north@example.com", role: "editor", squadId: "north", title: "Backend" },
    { email: "dev.south@example.com", role: "editor", squadId: "south", title: "Frontend" },
    { email: "floater@example.com", role: "reviewer", squadId: "north", noHome: true },
    { email: "gone@example.com", role: "editor", squadId: "north", deletedAt: "2026-12-01T00:00:00.000Z" },
  );
  return value;
};

const put = (body: unknown) => PUT(apiRequest("/api/access/level", { method: "PUT", body }));

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(registry());
});

describe("PUT /api/access/level", () => {
  it("refuses no session", async () => {
    setSession(null);
    await expectApiError(await put({ email: "dev.north@example.com", level: "junior" }), 401, "UNAUTHENTICATED");
  });

  it("lets the super admin set anyone's level, or clear it", async () => {
    setSession(sessionFor("super_admin"));
    const res = await put({ email: "dev.south@example.com", level: "staff" });
    expect(await res.json()).toEqual({ email: "dev.south@example.com", level: "staff" });
    expect(setUserLevel).toHaveBeenCalledWith("dev.south@example.com", "staff");
    await put({ email: "floater@example.com", level: null });
    expect(setUserLevel).toHaveBeenLastCalledWith("floater@example.com", null);
  });

  it("lets an EM set the level of their own squad's people only", async () => {
    setSession(sessionFor("em"));
    expect((await put({ email: "Dev.North@example.com", level: "senior" })).status).toBe(200);
    expect(setUserLevel).toHaveBeenCalledWith("dev.north@example.com", "senior");
    await expectApiError(await put({ email: "dev.south@example.com", level: "senior" }), 403, "FORBIDDEN");
    await expectApiError(await put({ email: "floater@example.com", level: "senior" }), 403, "FORBIDDEN");
    expect(setUserLevel).toHaveBeenCalledTimes(1);
  });

  it.each(["editor", "reviewer"] as const)("refuses a %s", async (role) => {
    setSession(sessionFor(role));
    await expectApiError(await put({ email: "dev.north@example.com", level: "junior" }), 403, "FORBIDDEN");
    expect(setUserLevel).not.toHaveBeenCalled();
  });

  it("answers 404 for someone not in Access or removed, and 400 for a bad level", async () => {
    setSession(sessionFor("super_admin"));
    await expectApiError(await put({ email: "nobody@example.com", level: "junior" }), 404);
    await expectApiError(await put({ email: "gone@example.com", level: "junior" }), 404);
    await expectApiError(await put({ email: "dev.north@example.com", level: "principal" }), 400);
    expect(setUserLevel).not.toHaveBeenCalled();
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(setUserLevel).mockRejectedValue(internalError());
    await expectNoLeak(await put({ email: "dev.north@example.com", level: "junior" }), "Could not save the level.");
  });
});
