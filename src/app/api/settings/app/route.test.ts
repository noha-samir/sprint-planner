import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  GENERIC_ROUTE_MESSAGE,
  internalError,
  isolateRouteTest,
  oversizedRequest,
  rolesExcept,
  sessionFor,
  setSession,
} from "@/test/routeTestUtils";
import { readEmailDomainSettings, writeAllowedEmailDomain } from "@/lib/config/appConfig";
import { GET, PUT } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/config/appConfig", () => ({
  readEmailDomainSettings: vi.fn(),
  writeAllowedEmailDomain: vi.fn(),
}));

const settings = { allowedEmailDomain: "example.com", source: "saved" };

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readEmailDomainSettings).mockResolvedValue(settings as never);
  vi.mocked(writeAllowedEmailDomain).mockResolvedValue("example.com");
});

describe("GET /api/settings/app", () => {
  it("is public: the sign-in page reads it with no session", async () => {
    setSession(null);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(settings);
  });

  it("hides internal error text behind the generic message", async () => {
    vi.mocked(readEmailDomainSettings).mockRejectedValue(internalError());
    await expectNoLeak(await GET(), GENERIC_ROUTE_MESSAGE);
  });
});

describe("PUT /api/settings/app", () => {
  const put = (body: unknown) => PUT(apiRequest("/api/settings/app", { method: "PUT", body }));

  it.each([null, ...rolesExcept("super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    const body = await expectApiError(await put({ allowedEmailDomain: "example.org" }), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    if (role) expect(body.error).toBe("Only a super admin can change the sign-in domain.");
    expect(writeAllowedEmailDomain).not.toHaveBeenCalled();
  });

  it("saves the domain and returns the effective settings", async () => {
    setSession(sessionFor("super_admin"));
    const res = await put({ allowedEmailDomain: "example.org" });
    expect(await res.json()).toEqual(settings);
    expect(writeAllowedEmailDomain).toHaveBeenCalledWith("example.org");
  });

  it.each([
    ["a non-string domain", { allowedEmailDomain: 42 }],
    ["a domain the store rejects", { allowedEmailDomain: "not a domain" }],
  ])("answers 400 for %s", async (_label, body) => {
    setSession(sessionFor("super_admin"));
    vi.mocked(writeAllowedEmailDomain).mockResolvedValue(null);
    const res = await expectApiError(await put(body), 400, "BAD_REQUEST");
    expect(res.error).toBe("Enter a domain such as example.com.");
  });

  it("answers 400 for a body that is not JSON and 413 for one over 256 KB", async () => {
    setSession(sessionFor("super_admin"));
    await expectApiError(await PUT(apiRequest("/api/settings/app", { method: "PUT", rawBody: "nope" })), 400);
    await expectApiError(await PUT(oversizedRequest("/api/settings/app", "PUT", 256 * 1024 + 1)), 413);
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("super_admin"));
    vi.mocked(writeAllowedEmailDomain).mockRejectedValue(internalError());
    await expectNoLeak(await put({ allowedEmailDomain: "example.org" }), GENERIC_ROUTE_MESSAGE);
  });
});
