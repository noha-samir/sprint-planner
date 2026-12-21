/** PUT /api/people/one-to-one-day: who may set a person's 1-1 day, and what reaches the people service. */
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
import { PersonMembershipError, setPersonOneToOneDay } from "@/lib/people";
import { PUT } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/registry")>()),
  readAccessRegistry: vi.fn(),
}));
vi.mock("@/lib/people", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/people")>()),
  setPersonOneToOneDay: vi.fn(),
}));

const PERSON = "acc-teammate";

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(setPersonOneToOneDay).mockResolvedValue(undefined);
});

describe("PUT /api/people/one-to-one-day", () => {
  const put = (body: unknown, squadId?: string) =>
    PUT(apiRequest("/api/people/one-to-one-day", { method: "PUT", body, ...(squadId ? { squadId } : {}) }));

  it.each([null, "reviewer"] as const)("refuses %s (no write access)", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await put({ accountId: PERSON, day: 3 }), role ? 403 : 401);
    expect(setPersonOneToOneDay).not.toHaveBeenCalled();
  });

  it("refuses an editor (only the EM or a super admin)", async () => {
    setSession(sessionFor("editor"));
    const body = await expectApiError(await put({ accountId: PERSON, day: 3 }), 403);
    expect(body.error).toBe("Only the squad's EM or a super admin sets 1-1 days.");
    expect(setPersonOneToOneDay).not.toHaveBeenCalled();
  });

  it.each(["em", "super_admin"] as const)("lets a %s set a day and go back to the default", async (role) => {
    setSession(sessionFor(role));
    const res = await put({ accountId: PERSON, day: 4 });
    expect(await res.json()).toEqual({ accountId: PERSON, day: 4 });
    expect(setPersonOneToOneDay).toHaveBeenCalledWith(HOME_SQUAD, PERSON, 4);

    await put({ accountId: PERSON, day: null });
    expect(setPersonOneToOneDay).toHaveBeenLastCalledWith(HOME_SQUAD, PERSON, null);
  });

  it("refuses an EM when the header names another squad", async () => {
    setSession(sessionFor("em"));
    await expectApiError(await put({ accountId: PERSON, day: 2 }, OTHER_SQUAD), 403);
    expect(setPersonOneToOneDay).not.toHaveBeenCalled();
  });

  it.each([0, 61, 2.5, "3"])("answers 400 for day %s", async (day) => {
    setSession(sessionFor("em"));
    const body = await expectApiError(await put({ accountId: PERSON, day }), 400);
    expect(body.error).toBe("Pick a person and a day from 1 to 60.");
  });

  it("answers 404 for someone who is not a home person of this squad", async () => {
    setSession(sessionFor("em"));
    vi.mocked(setPersonOneToOneDay).mockRejectedValue(
      new PersonMembershipError("That person is not one of this squad's home people.", 404),
    );
    const body = await expectApiError(await put({ accountId: "acc-stranger", day: 2 }), 404);
    expect(body.error).toBe("That person is not one of this squad's home people.");
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("em"));
    vi.mocked(setPersonOneToOneDay).mockRejectedValue(internalError());
    await expectNoLeak(await put({ accountId: PERSON, day: 2 }), "Could not save the 1-1 day.");
  });
});
