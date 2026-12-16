/** Route tests for GET/PUT /api/settings/capacity (shared reserved activities). */
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  internalError,
  isolateRouteTest,
  revokedSession,
  rolesExcept,
  sessionFor,
  setSession,
} from "@/test/routeTestUtils";
import { PublicError } from "@/lib/http/publicError";
import { readCapacitySettings, writeCapacitySettings } from "@/lib/capacity/capacitySettingsStore";
import type { ReservedActivity } from "@/lib/capacity/activities";
import { GET, PUT } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/capacity/capacitySettingsStore", () => ({
  readCapacitySettings: vi.fn(),
  writeCapacitySettings: vi.fn(),
}));

const activity: ReservedActivity = {
  id: "standup",
  name: "Standup",
  group: "ceremony",
  appliesTo: "all",
  when: "dailyExceptPlanning",
  notes: "",
  hours: {
    junior: { hours: 0.25, per: "workingDay" },
    senior: { hours: 0.25, per: "workingDay" },
    staff: null,
    engineeringManager: { hours: 0.5, per: "teamMember" },
    seniorEngineeringManager: null,
  },
};
const stored = { reservedActivities: [activity] };

const put = (body: unknown) => PUT(apiRequest("/api/settings/capacity", { method: "PUT", body }));

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readCapacitySettings).mockResolvedValue(stored);
  vi.mocked(writeCapacitySettings).mockResolvedValue(stored);
});

describe("GET /api/settings/capacity", () => {
  it("refuses no session and a revoked one", async () => {
    setSession(null);
    await expectApiError(await GET(), 401, "UNAUTHENTICATED");
    setSession(revokedSession("em"));
    await expectApiError(await GET(), 401, "UNAUTHENTICATED");
  });

  it.each(["reviewer", "editor", "em", "super_admin"] as const)("lets a %s read the activities", async (role) => {
    setSession(sessionFor(role));
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(stored);
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("editor"));
    vi.mocked(readCapacitySettings).mockRejectedValue(internalError());
    await expectNoLeak(await GET(), "Could not load the capacity settings.");
  });
});

describe("PUT /api/settings/capacity", () => {
  it.each([null, ...rolesExcept("super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await put(stored), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(writeCapacitySettings).not.toHaveBeenCalled();
  });

  it("saves the list", async () => {
    setSession(sessionFor("super_admin"));
    const res = await put(stored);
    expect(await res.json()).toEqual(stored);
    expect(writeCapacitySettings).toHaveBeenCalledWith(stored);
  });

  it.each([
    ["no list", {}],
    ["an unknown day rule", { reservedActivities: [{ ...activity, when: "sometimes" }] }],
    ["a level without per", { reservedActivities: [{ ...activity, hours: { ...activity.hours, junior: { hours: 1 } } }] }],
    ["more than 100 activities", { reservedActivities: Array.from({ length: 101 }, (_, i) => ({ ...activity, id: `a${i}` })) }],
  ])("answers 400 for %s", async (_label, body) => {
    setSession(sessionFor("super_admin"));
    await expectApiError(await put(body), 400);
    expect(writeCapacitySettings).not.toHaveBeenCalled();
  });

  it("passes on the store's validation message", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(writeCapacitySettings).mockRejectedValue(new PublicError("Standup is listed twice.", 400));
    const body = await expectApiError(await put(stored), 400);
    expect(body.error).toBe("Standup is listed twice.");
  });
});
