/** Route tests for GET/PUT /api/settings/board (shared mobile apps). */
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
import { readBoardSettings, writeBoardSettings } from "@/lib/settings/boardSettingsStore";
import { defaultStoryStatusCatalog } from "@/lib/scheduler/taskStatus";
import { GET, PUT } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/settings/boardSettingsStore", () => ({
  readBoardSettings: vi.fn(),
  writeBoardSettings: vi.fn(),
}));

const stored = {
  mobileApps: [
    { id: "orbit", name: "Orbit", hidden: false },
    { id: "harbor", name: "Harbor", hidden: true },
  ],
  storyStatuses: defaultStoryStatusCatalog(),
};

const put = (body: unknown) => PUT(apiRequest("/api/settings/board", { method: "PUT", body }));

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readBoardSettings).mockResolvedValue(stored);
  vi.mocked(writeBoardSettings).mockResolvedValue({ settings: stored, storiesRenamed: 0 });
});

describe("GET /api/settings/board", () => {
  it("refuses no session and a revoked one", async () => {
    setSession(null);
    await expectApiError(await GET(), 401, "UNAUTHENTICATED");
    setSession(revokedSession("em"));
    await expectApiError(await GET(), 401, "UNAUTHENTICATED");
  });

  it.each(["reviewer", "editor", "em", "super_admin"] as const)("lets a %s read the settings", async (role) => {
    setSession(sessionFor(role));
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(stored);
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("editor"));
    vi.mocked(readBoardSettings).mockRejectedValue(internalError());
    await expectNoLeak(await GET(), "Could not load the board settings.");
  });
});

describe("PUT /api/settings/board", () => {
  it.each([null, ...rolesExcept("super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await put(stored), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(writeBoardSettings).not.toHaveBeenCalled();
  });

  it("saves the list", async () => {
    setSession(sessionFor("super_admin"));
    const res = await put(stored);
    expect(await res.json()).toEqual({ settings: stored, storiesRenamed: 0 });
    expect(writeBoardSettings).toHaveBeenCalledWith(stored);
  });

  it("saves only the statuses, with the names they rename", async () => {
    setSession(sessionFor("super_admin"));
    const storyStatuses = [{ name: "QA", behavesLike: "Testing", hiddenByDefault: false, excludedFromSchedule: false, previousName: "Testing" }];
    await put({ storyStatuses });
    expect(writeBoardSettings).toHaveBeenCalledWith({ storyStatuses });
  });

  it.each([
    ["no part", {}],
    ["a status without behavesLike", { storyStatuses: [{ name: "QA", hiddenByDefault: false, excludedFromSchedule: false }] }],
    ["an app without hidden", { mobileApps: [{ id: "orbit", name: "Orbit" }] }],
    ["more than 20 apps", { mobileApps: Array.from({ length: 21 }, (_, i) => ({ id: `a${i}`, name: `A${i}`, hidden: false })) }],
  ])("answers 400 for %s", async (_label, body) => {
    setSession(sessionFor("super_admin"));
    await expectApiError(await put(body), 400);
    expect(writeBoardSettings).not.toHaveBeenCalled();
  });

  it("passes on the store's validation message", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(writeBoardSettings).mockRejectedValue(new PublicError("Apps cannot be removed, only hidden (harbor).", 400));
    const body = await expectApiError(await put({ mobileApps: [stored.mobileApps[0]] }), 400);
    expect(body.error).toBe("Apps cannot be removed, only hidden (harbor).");
  });
});
