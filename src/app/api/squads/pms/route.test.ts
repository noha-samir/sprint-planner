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
  testRegistry,
} from "@/test/routeTestUtils";
import { readAccessRegistry } from "@/lib/access/registry";
import { resolveSquadPmRosterNames } from "@/lib/tracker";
import { GET } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", () => ({ readAccessRegistry: vi.fn() }));
vi.mock("@/lib/tracker", () => ({ resolveSquadPmRosterNames: vi.fn() }));

const pms = { pmEmails: ["pm@example.com"], names: ["Pat Manager"] };

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(resolveSquadPmRosterNames).mockResolvedValue(pms as never);
});

describe("GET /api/squads/pms", () => {
  it("refuses a caller with no session", async () => {
    setSession(null);
    await expectApiError(await GET(apiRequest("/api/squads/pms")), 401, "UNAUTHENTICATED");
  });

  it.each(["reviewer", "editor", "em", "super_admin"] as const)("returns the squad's PMs to a %s", async (role) => {
    setSession(sessionFor(role));
    const res = await GET(apiRequest("/api/squads/pms"));
    expect(await res.json()).toEqual(pms);
    expect(resolveSquadPmRosterNames).toHaveBeenCalledWith(HOME_SQUAD);
  });

  it("refuses a member who asks for another squad (403)", async () => {
    setSession(sessionFor("reviewer"));
    await expectApiError(await GET(apiRequest("/api/squads/pms", { squadId: OTHER_SQUAD })), 403, "FORBIDDEN");
    expect(resolveSquadPmRosterNames).not.toHaveBeenCalled();
  });

  it("hides internal error text, also when squad lookup fails", async () => {
    setSession(sessionFor("reviewer"));
    vi.mocked(resolveSquadPmRosterNames).mockRejectedValue(internalError());
    await expectNoLeak(await GET(apiRequest("/api/squads/pms")), "Failed to resolve squad PMs");

    setSession(sessionFor("super_admin"));
    vi.mocked(readAccessRegistry).mockRejectedValue(internalError());
    await expectNoLeak(await GET(apiRequest("/api/squads/pms")), "Failed to resolve squad");
  });
});
