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
import { addPersonVacation, deletePersonVacation, loadVacationOwner, updatePersonVacation } from "@/lib/people";
import { DELETE, PATCH, POST } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/registry")>()),
  readAccessRegistry: vi.fn(),
}));
vi.mock("@/lib/people", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/people")>()),
  addPersonVacation: vi.fn(),
  deletePersonVacation: vi.fn(),
  loadVacationOwner: vi.fn(),
  updatePersonVacation: vi.fn(),
}));

/** sessionFor("editor") carries Jira account "acc-editor". */
const OWN = "acc-editor";
const SOMEONE_ELSE = "acc-teammate";
const dates = { startDate: "2026-12-20", endDate: "2026-12-24" };
const saved = { id: "vac-1", ...dates };

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(addPersonVacation).mockResolvedValue(saved as never);
  vi.mocked(updatePersonVacation).mockResolvedValue(saved as never);
  vi.mocked(loadVacationOwner).mockResolvedValue({ squadId: HOME_SQUAD, accountId: SOMEONE_ELSE } as never);
});

describe("POST /api/people/vacations", () => {
  const post = (body: unknown) => POST(apiRequest("/api/people/vacations", { method: "POST", body }));

  it.each([null, "reviewer"] as const)("refuses %s (no write access)", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await post({ accountId: SOMEONE_ELSE, ...dates }), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(addPersonVacation).not.toHaveBeenCalled();
  });

  it("lets an editor add their own days off only", async () => {
    setSession(sessionFor("editor"));
    const own = await post({ accountId: OWN, ...dates });
    expect(await own.json()).toEqual(saved);
    expect(addPersonVacation).toHaveBeenCalledWith(HOME_SQUAD, OWN, dates.startDate, dates.endDate);

    const other = await expectApiError(await post({ accountId: SOMEONE_ELSE, ...dates }), 403, "FORBIDDEN");
    expect(other.error).toBe("You can edit days off only for yourself.");
    expect(addPersonVacation).toHaveBeenCalledTimes(1);
  });

  it("refuses an editor with no Jira account on the session", async () => {
    setSession(sessionFor("editor", { jiraAccountId: null }));
    await expectApiError(await post({ accountId: OWN, ...dates }), 403);
  });

  it.each(["em", "super_admin"] as const)("lets a %s add days off for anyone on the squad", async (role) => {
    setSession(sessionFor(role));
    const res = await post({ accountId: SOMEONE_ELSE, ...dates });
    expect(res.status).toBe(200);
    expect(addPersonVacation).toHaveBeenCalledWith(HOME_SQUAD, SOMEONE_ELSE, dates.startDate, dates.endDate);
  });

  it("refuses an EM when the header names another squad (403)", async () => {
    setSession(sessionFor("em"));
    const res = await POST(apiRequest("/api/people/vacations", { method: "POST", body: { accountId: SOMEONE_ELSE, ...dates }, squadId: OTHER_SQUAD }));
    await expectApiError(res, 403, "FORBIDDEN");
    expect(addPersonVacation).not.toHaveBeenCalled();
  });

  it("answers 400 for dates that are not YYYY-MM-DD", async () => {
    setSession(sessionFor("em"));
    const body = await expectApiError(await post({ accountId: SOMEONE_ELSE, startDate: "20/12/2026", endDate: "" }), 400);
    expect(body.error).toBe("Enter a start date and an end date.");
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("em"));
    vi.mocked(addPersonVacation).mockRejectedValue(internalError());
    await expectNoLeak(await post({ accountId: SOMEONE_ELSE, ...dates }), "Failed to save days off");
  });
});

describe("PATCH /api/people/vacations", () => {
  const patch = (body: unknown) => PATCH(apiRequest("/api/people/vacations", { method: "PATCH", body }));

  it("refuses a reviewer", async () => {
    setSession(sessionFor("reviewer"));
    await expectApiError(await patch({ id: "vac-1", accountId: SOMEONE_ELSE, ...dates }), 403);
  });

  it("moves the dates for an EM", async () => {
    setSession(sessionFor("em"));
    const res = await patch({ id: "vac-1", accountId: SOMEONE_ELSE, ...dates });
    expect(await res.json()).toEqual(saved);
    expect(updatePersonVacation).toHaveBeenCalledWith(HOME_SQUAD, "vac-1", dates.startDate, dates.endDate);
  });

  it("answers 404 for a vacation on another squad (no cross-squad edit)", async () => {
    setSession(sessionFor("em"));
    vi.mocked(loadVacationOwner).mockResolvedValue({ squadId: OTHER_SQUAD, accountId: SOMEONE_ELSE } as never);
    await expectApiError(await patch({ id: "vac-1", accountId: SOMEONE_ELSE, ...dates }), 404, "NOT_FOUND");
    expect(updatePersonVacation).not.toHaveBeenCalled();
  });

  it("answers 400 when the vacation belongs to someone else than the body says", async () => {
    setSession(sessionFor("em"));
    await expectApiError(await patch({ id: "vac-1", accountId: OWN, ...dates }), 400);
  });

  it("refuses an editor moving a teammate's days off", async () => {
    setSession(sessionFor("editor"));
    await expectApiError(await patch({ id: "vac-1", accountId: SOMEONE_ELSE, ...dates }), 403);
    expect(updatePersonVacation).not.toHaveBeenCalled();
  });

  it("answers 400 without an id", async () => {
    setSession(sessionFor("em"));
    await expectApiError(await patch({ accountId: SOMEONE_ELSE, ...dates }), 400);
  });
});

describe("DELETE /api/people/vacations", () => {
  const del = (id: string) => DELETE(apiRequest(`/api/people/vacations?id=${id}`, { method: "DELETE" }));

  it("refuses a reviewer", async () => {
    setSession(sessionFor("reviewer"));
    await expectApiError(await del("vac-1"), 403);
  });

  it("lets an editor remove their own days off, not a teammate's", async () => {
    setSession(sessionFor("editor"));
    await expectApiError(await del("vac-1"), 403);
    vi.mocked(loadVacationOwner).mockResolvedValue({ squadId: HOME_SQUAD, accountId: OWN } as never);
    const res = await del("vac-2");
    expect(await res.json()).toEqual({ ok: true });
    expect(deletePersonVacation).toHaveBeenCalledWith(HOME_SQUAD, "vac-2");
  });

  it("answers 404 for an unknown vacation or one on another squad", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(loadVacationOwner).mockResolvedValueOnce(null);
    await expectApiError(await del("missing"), 404);
    vi.mocked(loadVacationOwner).mockResolvedValueOnce({ squadId: OTHER_SQUAD, accountId: OWN } as never);
    await expectApiError(await del("vac-9"), 404);
    expect(deletePersonVacation).not.toHaveBeenCalled();
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("em"));
    vi.mocked(deletePersonVacation).mockRejectedValue(internalError());
    await expectNoLeak(await del("vac-1"), "Failed to remove days off");
  });
});
