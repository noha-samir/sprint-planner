import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  HOME_SQUAD,
  internalError,
  isolateRouteTest,
  sessionFor,
  setSession,
  testRegistry,
} from "@/test/routeTestUtils";
import { readAccessRegistry } from "@/lib/access/registry";
import { createMappedResource, PersonMembershipError } from "@/lib/people";
import { GET, POST } from "./route";

const db = vi.hoisted(() => ({
  squad: { findMany: vi.fn() },
  personHome: { findMany: vi.fn(), findUnique: vi.fn() },
  jiraAccount: { findMany: vi.fn() },
  user: { findMany: vi.fn(), findUnique: vi.fn() },
}));

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: db }));
vi.mock("@/lib/access/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/registry")>()),
  readAccessRegistry: vi.fn(),
}));
vi.mock("@/lib/people", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/people")>()),
  createMappedResource: vi.fn(),
}));

const otherSquads = [
  { id: "east", name: "East" },
  { id: "south", name: "South" },
];

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  db.squad.findMany.mockResolvedValue(otherSquads);
  db.personHome.findMany.mockResolvedValue([{ jiraAccountId: "acc-s1", resourceName: "South Dev", squadId: "south" }]);
  db.jiraAccount.findMany.mockResolvedValue([{ accountId: "acc-s1", email: "south.dev@example.com" }]);
  db.user.findMany.mockResolvedValue([{ email: "south.dev@example.com", title: "Frontend", noHome: false, deletedAt: null }]);
  db.personHome.findUnique.mockResolvedValue({
    jiraAccountId: "acc-s1",
    resourceName: "South Dev",
    squadId: "south",
    squad: { id: "south", name: "South" },
  });
  db.user.findUnique.mockResolvedValue({ title: "Frontend", deletedAt: null });
  vi.mocked(createMappedResource).mockResolvedValue({ resource: { id: "res-1" } } as never);
});

describe("GET /api/people/borrows", () => {
  it("refuses no session and a reviewer (no write access)", async () => {
    setSession(null);
    await expectApiError(await GET(apiRequest("/api/people/borrows")), 401, "UNAUTHENTICATED");
    setSession(sessionFor("reviewer"));
    await expectApiError(await GET(apiRequest("/api/people/borrows")), 403, "FORBIDDEN");
    expect(db.squad.findMany).not.toHaveBeenCalled();
  });

  it("refuses an editor with its own message", async () => {
    setSession(sessionFor("editor"));
    const body = await expectApiError(await GET(apiRequest("/api/people/borrows")), 403, "FORBIDDEN");
    expect(body.error).toBe("Only an EM or super admin can borrow people.");
  });

  it("lists the other visible squads when no home squad is picked", async () => {
    setSession(sessionFor("em"));
    const res = await GET(apiRequest("/api/people/borrows"));
    expect(await res.json()).toEqual({ squads: otherSquads, people: [] });
    expect(db.squad.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { hidden: false, id: { not: HOME_SQUAD } } }),
    );
  });

  it("lists active Access people on the picked squad", async () => {
    setSession(sessionFor("super_admin"));
    const res = await GET(apiRequest("/api/people/borrows?homeSquadId=south"));
    expect(await res.json()).toEqual({
      squads: otherSquads,
      people: [{ accountId: "acc-s1", displayName: "South Dev", email: "south.dev@example.com", title: "Frontend" }],
    });
    expect(db.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ deletedAt: null }) }),
    );
  });

  it.each([
    ["an unsafe squad id", "../etc", "Pick a home squad or No home."],
    ["the open squad", HOME_SQUAD, "Pick a squad other than the one that is open."],
  ])("answers 400 for %s", async (_label, homeSquadId, message) => {
    setSession(sessionFor("em"));
    const body = await expectApiError(await GET(apiRequest(`/api/people/borrows?homeSquadId=${encodeURIComponent(homeSquadId)}`)), 400);
    expect(body.error).toBe(message);
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("em"));
    db.squad.findMany.mockRejectedValue(internalError());
    await expectNoLeak(await GET(apiRequest("/api/people/borrows")), "Could not load people to borrow.");
  });
});

describe("POST /api/people/borrows", () => {
  const borrow = { accountId: "acc-s1", displayName: "South Dev", email: "south.dev@example.com" };
  const post = (body: unknown) => POST(apiRequest("/api/people/borrows", { method: "POST", body }));

  it.each([null, "reviewer", "editor"] as const)("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await post(borrow), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(createMappedResource).not.toHaveBeenCalled();
  });

  it("borrows the person onto the open squad with zero hours", async () => {
    setSession(sessionFor("em"));
    const res = await post(borrow);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ resource: { id: "res-1" }, homeSquadName: "South", boardVersions: {} });
    expect(createMappedResource).toHaveBeenCalledWith(HOME_SQUAD, {
      type: "FE",
      accountId: "acc-s1",
      displayName: "South Dev",
      capacityHours: 0,
      intent: "borrow",
      email: "south.dev@example.com",
    });
  });

  it.each([
    ["has no home squad", () => db.personHome.findUnique.mockResolvedValue(null), "That person has no home squad yet."],
    [
      "already belongs to this squad",
      () => db.personHome.findUnique.mockResolvedValue({ jiraAccountId: "acc-s1", resourceName: "x", squadId: HOME_SQUAD, squad: null }),
      "\"South Dev\" already belongs to this squad. Pick someone from another squad.",
    ],
    [
      "was removed from Access",
      () => db.user.findUnique.mockResolvedValue({ title: "Frontend", deletedAt: new Date("2026-12-01") }),
      "That person was removed from Access.",
    ],
  ])("answers 400 when the person %s", async (_label, arrange, message) => {
    setSession(sessionFor("em"));
    arrange();
    const body = await expectApiError(await post(borrow), 400);
    expect(body.error).toBe(message);
    expect(createMappedResource).not.toHaveBeenCalled();
  });

  it("answers 400 for a bad body", async () => {
    setSession(sessionFor("em"));
    const body = await expectApiError(await post({ accountId: "" }), 400);
    expect(body.error).toBe("Pick a person to borrow.");
  });

  it("passes on the person service's own conflict message", async () => {
    setSession(sessionFor("em"));
    vi.mocked(createMappedResource).mockRejectedValue(new PersonMembershipError("South Dev is already borrowed here."));
    const body = await expectApiError(await post(borrow), 409, "CONFLICT");
    expect(body.error).toBe("South Dev is already borrowed here.");
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("em"));
    vi.mocked(createMappedResource).mockRejectedValue(internalError());
    await expectNoLeak(await post(borrow), "Could not borrow this person.");
  });
});
