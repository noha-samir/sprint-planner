import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  expectApiError,
  expectNoLeak,
  GENERIC_ROUTE_MESSAGE,
  internalError,
  isolateRouteTest,
  revokedSession,
  sessionFor,
  setSession,
  testRegistry,
} from "@/test/routeTestUtils";
import { readAccessRegistry } from "@/lib/access/registry";
import { GET } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", () => ({ readAccessRegistry: vi.fn() }));

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  const registry = testRegistry();
  registry.squads.push({ id: "west", name: "West", emEmail: "", pmEmails: [], hidden: true });
  vi.mocked(readAccessRegistry).mockResolvedValue(registry);
});

describe("GET /api/squads", () => {
  it("refuses no session and a revoked one", async () => {
    setSession(null);
    await expectApiError(await GET(), 401, "UNAUTHENTICATED");
    setSession(revokedSession());
    await expectApiError(await GET(), 401, "UNAUTHENTICATED");
  });

  it.each(["reviewer", "editor", "em"] as const)("gives a %s only the squad they signed into", async (role) => {
    setSession(sessionFor(role, { squadId: "south", allowedSquads: ["south", "north"] }));
    const res = await GET();
    expect(await res.json()).toEqual({ squads: [{ id: "south", name: "South", icon: null }] });
  });

  it("gives a super admin every squad that is not hidden", async () => {
    setSession(sessionFor("super_admin"));
    const res = await GET();
    expect(await res.json()).toEqual({
      squads: [
        { id: "north", name: "North", icon: null },
        { id: "south", name: "South", icon: null },
        { id: "east", name: "East", icon: null },
      ],
    });
  });

  it("hides internal error text behind the generic message", async () => {
    setSession(sessionFor("em"));
    vi.mocked(readAccessRegistry).mockRejectedValue(internalError());
    await expectNoLeak(await GET(), GENERIC_ROUTE_MESSAGE);
  });
});
