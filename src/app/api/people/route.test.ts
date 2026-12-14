import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  HOME_SQUAD,
  internalError,
  isolateRouteTest,
  OTHER_SQUAD,
  revokedSession,
  rolesExcept,
  sessionFor,
  setSession,
  testRegistry,
} from "@/test/routeTestUtils";
import { readAccessRegistry } from "@/lib/access/registry";
import { choosePersonHome, listDuplicateHomes, loadSquadPeople } from "@/lib/people";
import { GET, PUT } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/registry")>()),
  readAccessRegistry: vi.fn(),
}));
vi.mock("@/lib/people", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/people")>()),
  choosePersonHome: vi.fn(),
  listDuplicateHomes: vi.fn(),
  loadSquadPeople: vi.fn(),
}));

const roster = { people: [{ accountId: "acc-1", displayName: "Dev One" }], borrows: [], vacations: [] };
const duplicates = [{ accountId: "acc-2", squads: ["north", "south"] }];

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(loadSquadPeople).mockResolvedValue(roster as never);
  vi.mocked(listDuplicateHomes).mockResolvedValue(duplicates as never);
});

describe("GET /api/people", () => {
  it("refuses no session and a revoked session", async () => {
    setSession(null);
    await expectApiError(await GET(apiRequest("/api/people")), 401, "UNAUTHENTICATED");
    setSession(revokedSession());
    await expectApiError(await GET(apiRequest("/api/people")), 401, "UNAUTHENTICATED");
    expect(loadSquadPeople).not.toHaveBeenCalled();
  });

  it.each(["reviewer", "editor", "em", "super_admin"] as const)("returns the squad roster to a %s", async (role) => {
    setSession(sessionFor(role));
    const res = await GET(apiRequest("/api/people"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(roster);
    expect(loadSquadPeople).toHaveBeenCalledWith(HOME_SQUAD, { includeDuplicates: false });
  });

  it("refuses a member who asks for another squad (403)", async () => {
    setSession(sessionFor("em"));
    await expectApiError(await GET(apiRequest("/api/people", { squadId: OTHER_SQUAD })), 403, "FORBIDDEN");
    expect(loadSquadPeople).not.toHaveBeenCalled();
  });

  it("shows duplicate accounts only to a super admin", async () => {
    setSession(sessionFor("em"));
    const em = await GET(apiRequest("/api/people?part=duplicates"));
    expect(await em.json()).toEqual({ duplicates: [] });
    expect(listDuplicateHomes).not.toHaveBeenCalled();

    setSession(sessionFor("super_admin"));
    const admin = await GET(apiRequest("/api/people?part=duplicates"));
    expect(await admin.json()).toEqual({ duplicates });
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("editor"));
    vi.mocked(loadSquadPeople).mockRejectedValue(internalError());
    await expectNoLeak(await GET(apiRequest("/api/people")), "Failed to load people");
  });
});

describe("PUT /api/people (choose a home squad for a duplicate)", () => {
  const put = (body: unknown) => PUT(apiRequest("/api/people", { method: "PUT", body }));

  it.each([null, ...rolesExcept("super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await put({ accountId: "acc-2", squadId: "north" }), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(choosePersonHome).not.toHaveBeenCalled();
  });

  it("sets the home and returns the remaining duplicates", async () => {
    setSession(sessionFor("super_admin"));
    const res = await put({ accountId: "acc-2", squadId: "south" });
    expect(await res.json()).toEqual({ duplicates });
    expect(choosePersonHome).toHaveBeenCalledWith("acc-2", "south");
  });

  it("answers 400 for a bad body", async () => {
    setSession(sessionFor("super_admin"));
    const body = await expectApiError(await put({ accountId: "" }), 400, "BAD_REQUEST");
    expect(body.error).toBe("Pick a person and a home squad.");
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(choosePersonHome).mockRejectedValue(internalError());
    await expectNoLeak(await put({ accountId: "acc-2", squadId: "south" }), "Failed to set the home squad");
  });
});
