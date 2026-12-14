import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  internalError,
  isolateRouteTest,
  rolesExcept,
  sessionFor,
  setSession,
} from "@/test/routeTestUtils";
import { assertActiveSuperAdminRemains, readAccessSnapshot, softDeleteAccessUser } from "@/lib/access/registry";
import { bumpSessionVersions } from "@/lib/authz/sessionRevocation";
import { PublicError } from "@/lib/http/publicError";
import { AccessPersonError, createOrUpdateAccessPerson } from "@/lib/people";
import { DELETE, POST } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/registry")>()),
  assertActiveSuperAdminRemains: vi.fn(),
  readAccessSnapshot: vi.fn(),
  softDeleteAccessUser: vi.fn(),
}));
vi.mock("@/lib/authz/sessionRevocation", () => ({ bumpSessionVersions: vi.fn() }));
vi.mock("@/lib/people", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/people")>()),
  createOrUpdateAccessPerson: vi.fn(),
}));

const person = {
  email: "new.dev@example.com",
  jiraDisplayName: "New Dev",
  title: "Backend",
  homeSquadId: "north",
  credentialSquadId: "north",
};

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessSnapshot).mockResolvedValue("same");
  vi.mocked(createOrUpdateAccessPerson).mockResolvedValue({ email: person.email } as never);
});

describe("POST /api/access/people", () => {
  const post = (body: unknown) => POST(apiRequest("/api/access/people", { method: "POST", body }));

  it("refuses a caller with no session", async () => {
    setSession(null);
    await expectApiError(await post(person), 401, "UNAUTHENTICATED");
  });

  it.each(rolesExcept("super_admin"))("refuses a %s (EMs cannot add people here)", async (role) => {
    setSession(sessionFor(role));
    await expectApiError(await post(person), 403, "FORBIDDEN");
    expect(createOrUpdateAccessPerson).not.toHaveBeenCalled();
  });

  it("saves the person and leaves sessions alone when nothing that matters changed", async () => {
    setSession(sessionFor("super_admin"));
    const res = await post(person);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ email: person.email, boardVersions: {} });
    expect(createOrUpdateAccessPerson).toHaveBeenCalledWith(expect.objectContaining(person));
    expect(assertActiveSuperAdminRemains).toHaveBeenCalledWith([person.email], false);
    expect(bumpSessionVersions).not.toHaveBeenCalled();
  });

  it("revokes sessions when the email changes", async () => {
    setSession(sessionFor("super_admin"));
    await post({ ...person, previousEmail: "old.dev@example.com" });
    expect(bumpSessionVersions).toHaveBeenCalledWith([person.email, "old.dev@example.com"]);
  });

  it("revokes sessions when access changed", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(readAccessSnapshot).mockResolvedValueOnce("before").mockResolvedValueOnce("after");
    await post(person);
    expect(bumpSessionVersions).toHaveBeenCalledWith([person.email]);
  });

  it("answers 400 when a required field is missing", async () => {
    setSession(sessionFor("super_admin"));
    const body = await expectApiError(await post({ ...person, title: "Wizard" }), 400, "BAD_REQUEST");
    expect(body.error).toBe("Fill email, Jira name, title, and squad.");
  });

  it("returns Jira name candidates from the person service", async () => {
    setSession(sessionFor("super_admin"));
    const candidates = [{ accountId: "acc-1", displayName: "New Dev" }];
    vi.mocked(createOrUpdateAccessPerson).mockRejectedValue(
      new AccessPersonError("More than one Jira user has that name.", 409, candidates as never),
    );
    const body = await expectApiError(await post(person), 409, "CONFLICT");
    expect(body.candidates).toEqual(candidates);
  });

  it("refuses to demote the last super admin", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(assertActiveSuperAdminRemains).mockRejectedValue(
      new PublicError("At least one active Super Admin must remain.", 400),
    );
    const body = await expectApiError(await post({ ...person, email: "super-admin@example.com" }), 400);
    expect(body.error).toBe("At least one active Super Admin must remain.");
    expect(createOrUpdateAccessPerson).not.toHaveBeenCalled();
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(createOrUpdateAccessPerson).mockRejectedValue(internalError());
    await expectNoLeak(await post(person), "Could not save this person.");
  });
});

describe("DELETE /api/access/people", () => {
  const del = (body: unknown) => DELETE(apiRequest("/api/access/people", { method: "DELETE", body }));

  it.each([null, ...rolesExcept("super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await del({ email: "editor@example.com" }), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(softDeleteAccessUser).not.toHaveBeenCalled();
  });

  it("soft-deletes the person and revokes their sessions", async () => {
    setSession(sessionFor("super_admin"));
    const res = await del({ email: "Editor@example.com" });
    expect(await res.json()).toEqual({ email: "editor@example.com", deleted: true });
    expect(assertActiveSuperAdminRemains).toHaveBeenCalledWith(["editor@example.com"], false);
    expect(softDeleteAccessUser).toHaveBeenCalledWith("editor@example.com");
    expect(bumpSessionVersions).toHaveBeenCalledWith(["editor@example.com"]);
  });

  it("answers 400 without an email", async () => {
    setSession(sessionFor("super_admin"));
    const body = await expectApiError(await del({}), 400, "BAD_REQUEST");
    expect(body.error).toBe("Pick a person to remove.");
  });

  it("refuses to remove the last super admin", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(assertActiveSuperAdminRemains).mockRejectedValue(
      new PublicError("At least one active Super Admin must remain.", 400),
    );
    await expectApiError(await del({ email: "super-admin@example.com" }), 400);
    expect(softDeleteAccessUser).not.toHaveBeenCalled();
  });

  it("answers 404 for someone not in Access", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(softDeleteAccessUser).mockRejectedValue(Object.assign(new Error("not found"), { code: "P2025" }));
    await expectApiError(await del({ email: "nobody@example.com" }), 404, "NOT_FOUND");
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(softDeleteAccessUser).mockRejectedValue(internalError());
    await expectNoLeak(await del({ email: "editor@example.com" }), "Could not remove this person.");
  });
});
