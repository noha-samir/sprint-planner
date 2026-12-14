import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  GENERIC_ROUTE_MESSAGE,
  internalError,
  isolateRouteTest,
  oversizedRequest,
  testRegistry,
} from "@/test/routeTestUtils";
import { readAccessRegistry } from "@/lib/access/registry";
import { clearExpiredJiraApiTokens, upsertJiraAccount } from "@/lib/authz/jiraAccountsStore";
import { resolveEntitlements } from "@/lib/authz/resolveEntitlements";
import { getAllowedEmailDomain } from "@/lib/config/appConfig";
import { consumeSharedRateLimit } from "@/lib/security/rateLimit";
import { getTracker } from "@/lib/tracker";
import { POST } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", () => ({ readAccessRegistry: vi.fn() }));
vi.mock("@/lib/authz/jiraAccountsStore", () => ({ upsertJiraAccount: vi.fn(), clearExpiredJiraApiTokens: vi.fn() }));
vi.mock("@/lib/authz/resolveEntitlements", () => ({ resolveEntitlements: vi.fn() }));
vi.mock("@/lib/config/appConfig", () => ({ getAllowedEmailDomain: vi.fn() }));
vi.mock("@/lib/security/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/security/rateLimit")>()),
  consumeSharedRateLimit: vi.fn(),
}));
vi.mock("@/lib/tracker", () => ({ getTracker: vi.fn() }));

const verifySignIn = vi.fn();
const profile = { accountId: "acc-dev", displayName: "Dev Person" };
const credentials = { email: "Dev@Example.com ", apiKey: " token-123 " };
const post = (body: unknown, headers?: Record<string, string>) =>
  POST(apiRequest("/api/auth/pre-sign-in", { method: "POST", body, headers }));

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(consumeSharedRateLimit).mockResolvedValue({ ok: true } as never);
  vi.mocked(getAllowedEmailDomain).mockResolvedValue("example.com");
  vi.mocked(getTracker).mockReturnValue({ name: "Jira", verifySignIn } as never);
  verifySignIn.mockResolvedValue(profile);
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(resolveEntitlements).mockResolvedValue({ globalAdmin: false, memberships: [{ squadId: "north", role: "editor" }] });
  vi.mocked(clearExpiredJiraApiTokens).mockResolvedValue(0 as never);
});

describe("POST /api/auth/pre-sign-in", () => {
  it("rate limits per IP before reading the body", async () => {
    vi.mocked(consumeSharedRateLimit).mockResolvedValueOnce({ ok: false, retryAfterSec: 42 } as never);
    const res = await post(credentials, { "x-forwarded-for": "203.0.113.9, 10.0.0.1" });
    const body = await expectApiError(res, 429, "RATE_LIMITED");
    expect(body.error).toBe("Too many sign-in attempts. Try again later.");
    expect(res.headers.get("Retry-After")).toBe("42");
    expect(consumeSharedRateLimit).toHaveBeenCalledWith("pre-sign-in:203.0.113.9", 20, 60_000);
    expect(verifySignIn).not.toHaveBeenCalled();
  });

  it("rate limits per email after the IP check", async () => {
    vi.mocked(consumeSharedRateLimit)
      .mockResolvedValueOnce({ ok: true } as never)
      .mockResolvedValueOnce({ ok: false, retryAfterSec: 7 } as never);
    const res = await post(credentials);
    await expectApiError(res, 429, "RATE_LIMITED");
    expect(res.headers.get("Retry-After")).toBe("7");
    expect(consumeSharedRateLimit).toHaveBeenLastCalledWith("pre-sign-in-email:dev@example.com", 10, 60_000);
    expect(verifySignIn).not.toHaveBeenCalled();
  });

  it.each([
    ["no email", { apiKey: "token" }],
    ["no API key", { email: "dev@example.com" }],
    ["an email off the allowed domain", { email: "dev@example.org", apiKey: "token" }],
  ])("answers 401 for %s without calling the tracker", async (_label, body) => {
    const res = await expectApiError(await post(body), 401, "UNAUTHENTICATED");
    expect(res.error).toBe("Invalid credentials");
    expect(verifySignIn).not.toHaveBeenCalled();
  });

  it("answers 400 for a body that is not JSON and 413 for one over 256 KB", async () => {
    await expectApiError(await POST(apiRequest("/api/auth/pre-sign-in", { method: "POST", rawBody: "{" })), 400);
    await expectApiError(await POST(oversizedRequest("/api/auth/pre-sign-in", "POST", 256 * 1024 + 1)), 413);
  });

  it("answers 401 when the tracker rejects the token, and stores nothing", async () => {
    verifySignIn.mockResolvedValue(null);
    const body = await expectApiError(await post(credentials), 401);
    expect(body.error).toBe("Invalid Jira email or API key");
    expect(verifySignIn).toHaveBeenCalledWith("dev@example.com", "token-123");
    expect(upsertJiraAccount).not.toHaveBeenCalled();
  });

  it("refuses a person whose Sprint Planner access is off, and stores nothing", async () => {
    const registry = testRegistry();
    registry.users.push({ email: "dev@example.com", role: "editor", squadId: "north", plannerAccess: false });
    vi.mocked(readAccessRegistry).mockResolvedValue(registry);
    const body = await expectApiError(await post(credentials), 403, "FORBIDDEN");
    expect(body.error).toBe("This account does not have Sprint Planner access.");
    expect(upsertJiraAccount).not.toHaveBeenCalled();
  });

  it("refuses a member with no squad that still exists", async () => {
    vi.mocked(resolveEntitlements).mockResolvedValue({ globalAdmin: false, memberships: [{ squadId: "west", role: "em" }] });
    const body = await expectApiError(await post(credentials), 403);
    expect(body.error).toBe("No squad access for this account");
    expect(upsertJiraAccount).not.toHaveBeenCalled();
  });

  it("returns a member's squads and stores the verified token", async () => {
    vi.mocked(resolveEntitlements).mockResolvedValue({
      globalAdmin: false,
      memberships: [
        { squadId: "north", role: "editor" },
        { squadId: "south", role: "reviewer" },
      ],
    });
    const res = await post(credentials);
    expect(await res.json()).toEqual({
      mode: "member",
      needsSquadPicker: false,
      displayName: "Dev Person",
      accountId: "acc-dev",
      // An editor with no EM role only picks among the squads where they edit.
      squads: [{ id: "north", name: "North", role: "editor" }],
    });
    expect(upsertJiraAccount).toHaveBeenCalledWith("dev@example.com", "acc-dev", "token-123");
    expect(clearExpiredJiraApiTokens).toHaveBeenCalled();
  });

  it("returns every visible squad to a super admin", async () => {
    vi.mocked(resolveEntitlements).mockResolvedValue({ globalAdmin: true, memberships: [] });
    const res = await post(credentials);
    const body = (await res.json()) as { mode: string; needsSquadPicker: boolean; squads: Array<{ id: string }> };
    expect(body.mode).toBe("super_admin");
    expect(body.needsSquadPicker).toBe(true);
    expect(body.squads.map((s) => s.id)).toEqual(["north", "south", "east"]);
    expect(upsertJiraAccount).toHaveBeenCalledWith("dev@example.com", "acc-dev", "token-123");
  });

  it("hides internal error text from the registry and from the tracker", async () => {
    vi.mocked(resolveEntitlements).mockRejectedValue(internalError());
    await expectNoLeak(await post(credentials), "Access registry unavailable");

    verifySignIn.mockRejectedValue(internalError());
    await expectNoLeak(await post(credentials), GENERIC_ROUTE_MESSAGE);
  });
});
