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
import { readSharedSprintSettings, writeSharedSprintSettings } from "@/lib/planner/sprintSettingsStore";
import { GET, PUT } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/planner/sprintSettingsStore", () => ({
  readSharedSprintSettings: vi.fn(),
  writeSharedSprintSettings: vi.fn(),
}));

const stored = {
  hoursPerDay: 8,
  devHoursPerDay: 6,
  workdayStartHour: 9,
  sprintWorkingDays: 10,
  defaultReleaseStrategy: "earliestStoriesFirst",
  holidays: ["2026-12-25"],
};
/** What an older open tab sends: no devHoursPerDay. */
const withoutDevHours = Object.fromEntries(Object.entries(stored).filter(([key]) => key !== "devHoursPerDay"));

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readSharedSprintSettings).mockResolvedValue(stored as never);
  vi.mocked(writeSharedSprintSettings).mockResolvedValue({ settings: stored, squadsUpdated: 3 } as never);
});

describe("GET /api/settings/sprint", () => {
  it("refuses no session and a revoked one", async () => {
    setSession(null);
    await expectApiError(await GET(), 401, "UNAUTHENTICATED");
    setSession(revokedSession());
    await expectApiError(await GET(), 401, "UNAUTHENTICATED");
  });

  it.each(["reviewer", "editor", "em", "super_admin"] as const)("lets a %s read the settings", async (role) => {
    setSession(sessionFor(role));
    const res = await GET();
    expect(await res.json()).toEqual(stored);
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("editor"));
    vi.mocked(readSharedSprintSettings).mockRejectedValue(internalError());
    await expectNoLeak(await GET(), "Could not load the sprint settings.");
  });
});

describe("PUT /api/settings/sprint", () => {
  const put = (body: unknown) => PUT(apiRequest("/api/settings/sprint", { method: "PUT", body }));

  it.each([null, ...rolesExcept("super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await put({ ...stored, apply: "now" }), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(writeSharedSprintSettings).not.toHaveBeenCalled();
  });

  it("saves and passes the apply mode separately", async () => {
    setSession(sessionFor("super_admin"));
    const res = await put({ ...stored, apply: "next_sprint" });
    expect(await res.json()).toEqual({ settings: stored, squadsUpdated: 3 });
    expect(writeSharedSprintSettings).toHaveBeenCalledWith(stored, "next_sprint");
  });

  it("keeps the saved dev hours when an older tab leaves them out", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(readSharedSprintSettings).mockResolvedValue({ ...stored, devHoursPerDay: 5 } as never);
    await put({ ...withoutDevHours, apply: "now" });
    expect(writeSharedSprintSettings).toHaveBeenCalledWith({ ...stored, devHoursPerDay: 5 }, "now");
  });

  it.each([
    ["no apply mode", { ...stored }],
    ["a fractional hour", { ...stored, hoursPerDay: 7.5, apply: "now" }],
    ["an unknown strategy", { ...stored, defaultReleaseStrategy: "random", apply: "now" }],
  ])("answers 400 for %s", async (_label, body) => {
    setSession(sessionFor("super_admin"));
    const res = await expectApiError(await put(body), 400, "BAD_REQUEST");
    expect(res.error).toBe("Invalid sprint settings.");
  });

  it("passes on the store's own range errors", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(writeSharedSprintSettings).mockRejectedValue(new PublicError("Hours per day must be between 1 and 24.", 400));
    const body = await expectApiError(await put({ ...stored, hoursPerDay: 99, apply: "now" }), 400);
    expect(body.error).toBe("Hours per day must be between 1 and 24.");
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(writeSharedSprintSettings).mockRejectedValue(internalError());
    await expectNoLeak(await put({ ...stored, apply: "now" }), "Could not save the sprint settings.");
  });
});
