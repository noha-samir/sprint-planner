/**
 * Shared helpers for API route tests (src/app/api/**\/route.test.ts).
 *
 * Route tests call the exported handler directly (`await GET(request)`) and never touch a real
 * database or the network. Every route test file must mock, at the top of the file:
 *
 *   vi.mock("@/auth", () => ({ auth: vi.fn() }));
 *   vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));   // or a stub with the models the route reads
 *
 * plus the store/service modules the route calls, and start each test with `vi.resetAllMocks()` and
 * `isolateRouteTest()` (so a mocked rejection never carries over to the next test). The session comes from `setSession`, which drives
 * the mocked `auth()`; the role checks in `@/lib/access/server` stay real, so the tests exercise the
 * same access rules as production. Only made-up data is used: example.com emails and squads named
 * north, south and east.
 */
import type { Session } from "next-auth";
import { expect, vi, type Mock } from "vitest";
import { auth } from "@/auth";
import type { AccessRegistry } from "@/lib/access/registry";

/** Every role a signed-in person can hold. */
export const ALL_ROLES = ["reviewer", "editor", "em", "super_admin"] as const;

/** A role a signed-in person can hold. */
export type TestRole = (typeof ALL_ROLES)[number];

/** The squad the test sessions sign into unless a test says otherwise. */
export const HOME_SQUAD = "north";

/** Another squad that exists in {@link testRegistry}, used for cross-squad checks. */
export const OTHER_SQUAD = "south";

/** Text an "unexpected" error carries in tests; a response must never contain it. */
export const SECRET_ERROR_TEXT = "connect ECONNREFUSED 10.0.0.7:5432 password=hunter2";

/** The generic message `withRoute` answers with for an unexpected failure. */
export const GENERIC_ROUTE_MESSAGE = "Something went wrong. Please try again.";

/**
 * Roles that are refused by a check, i.e. every role except the allowed ones.
 * @param allowed - Roles the route lets through.
 */
export const rolesExcept = (...allowed: TestRole[]): TestRole[] => ALL_ROLES.filter((role) => !allowed.includes(role));

/**
 * A NextAuth session for one role, signed into one squad (as `auth()` returns it after sign-in).
 * Super admins get `globalAdmin: true`; members get only the squad they signed into.
 * @param role - The session role.
 * @param options - Squad, email, Jira account id, and any extra user fields.
 */
export const sessionFor = (
  role: TestRole,
  options: { squadId?: string | null; email?: string; jiraAccountId?: string | null } & Partial<Session["user"]> = {},
): Session => {
  const { squadId = HOME_SQUAD, email = `${role.replace("_", "-")}@example.com`, jiraAccountId = `acc-${role}`, ...rest } =
    options;
  return {
    expires: "2099-01-01T00:00:00.000Z",
    user: {
      email,
      role,
      squadId,
      globalAdmin: role === "super_admin",
      allowedSquads: squadId ? [squadId] : [],
      squadRoles: squadId && role !== "super_admin" ? { [squadId]: role } : {},
      jiraAccountId,
      ...rest,
    },
  } as Session;
};

/** A session whose access was revoked after sign-in (the route must treat it as signed out). */
export const revokedSession = (role: TestRole = "em"): Session => ({
  ...sessionFor(role),
  error: "SessionRevoked",
});

/**
 * Make the mocked `auth()` return this session (null = not signed in).
 * Needs `vi.mock("@/auth", () => ({ auth: vi.fn() }))` in the test file.
 * @param session - The session, or null.
 */
export const setSession = (session: Session | null): void => {
  (auth as unknown as Mock<() => Promise<Session | null>>).mockResolvedValue(session);
};

/**
 * An access registry with three visible squads (north, south, east) and one active super admin.
 * Returned by the mocked `readAccessRegistry`, which super-admin squad resolution reads.
 */
export const testRegistry = (): AccessRegistry => ({
  squads: [
    { id: "north", name: "North", emEmail: "em@example.com", pmEmails: ["pm@example.com"], hidden: false },
    { id: "south", name: "South", emEmail: "lead.south@example.com", pmEmails: [], hidden: false },
    { id: "east", name: "East", emEmail: "lead.east@example.com", pmEmails: [], hidden: false },
  ],
  users: [
    { email: "super-admin@example.com", role: "super_admin", squadId: "north", plannerAccess: true },
    { email: "em@example.com", role: "em", squadId: "north" },
    { email: "editor@example.com", role: "editor", squadId: "north" },
  ],
  squadAccounts: [],
});

type RequestOptions = {
  method?: string;
  /** JSON body (stringified). */
  body?: unknown;
  /** Raw body text, sent as is (for malformed JSON). */
  rawBody?: string;
  /** Sent as the `x-squad-id` header. */
  squadId?: string;
  headers?: Record<string, string>;
};

/**
 * Build a request for a route handler.
 * @param path - Path and query, e.g. "/api/board?squadId=north".
 * @param options - Method, JSON or raw body, `x-squad-id`, extra headers.
 */
export const apiRequest = (path: string, options: RequestOptions = {}): Request => {
  const headers = new Headers(options.headers);
  if (options.squadId) headers.set("x-squad-id", options.squadId);
  let body: string | undefined;
  if (options.rawBody !== undefined) {
    body = options.rawBody;
  } else if (options.body !== undefined) {
    body = JSON.stringify(options.body);
  }
  if (body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json");
  return new Request(`http://localhost${path}`, { method: options.method ?? (body === undefined ? "GET" : "POST"), headers, body });
};

/**
 * A request whose declared Content-Length is over `bytes` (the body itself is tiny), to hit the
 * size limit of `readJsonBody` without building a huge string.
 * @param path - Path and query.
 * @param method - HTTP method.
 * @param bytes - Declared length.
 */
export const oversizedRequest = (path: string, method: string, bytes: number, squadId?: string): Request =>
  apiRequest(path, { method, rawBody: "{}", squadId, headers: { "content-length": String(bytes) } });

/**
 * Assert a response is an error in the standard shape `{ error: string, code: string }` and return its body.
 * @param res - The response.
 * @param status - Expected HTTP status.
 * @param code - Expected `code`, when the test cares.
 */
export const expectApiError = async (
  res: Response,
  status: number,
  code?: string,
): Promise<Record<string, unknown>> => {
  expect(res.status).toBe(status);
  const body = (await res.json()) as Record<string, unknown>;
  expect(typeof body.error).toBe("string");
  expect(typeof body.code).toBe("string");
  if (code) expect(body.code).toBe(code);
  return body;
};

/**
 * Assert an unexpected failure answered 500 with a safe message and none of {@link SECRET_ERROR_TEXT}.
 * @param res - The response.
 * @param message - The expected public message (defaults to the `withRoute` fallback).
 */
export const expectNoLeak = async (res: Response, message?: string): Promise<void> => {
  const body = await expectApiError(res, 500, "INTERNAL");
  expect(JSON.stringify(body)).not.toContain("hunter2");
  expect(JSON.stringify(body)).not.toContain("ECONNREFUSED");
  if (message) expect(body.error).toBe(message);
};

/** An Error carrying internal details, for "errors never leak" tests. */
export const internalError = (): Error => new Error(SECRET_ERROR_TEXT);

/** Tracker credentials the mocked `requireJiraApiCredentials` hands to the fake tracker. */
export const TEST_TRACKER_CREDENTIALS = {
  siteUrl: "https://north-example.atlassian.net",
  email: "editor@example.com",
  apiToken: "test-token",
};

/**
 * A stand-in for the app's Tracker (`getTracker()`): every method is a `vi.fn()` with no
 * implementation, so a test states exactly what the tracker answers. Build it inside the
 * `vi.mock("@/lib/tracker", ...)` factory:
 *
 *   vi.mock("@/lib/tracker", async (importOriginal) => {
 *     const tracker = (await import("@/test/routeTestUtils")).createFakeTracker();
 *     return { ...(await importOriginal<typeof import("@/lib/tracker")>()), getTracker: () => tracker };
 *   });
 *
 * Keeping the real module underneath keeps the real requireReadAccess / requireWriteAccess checks.
 */
export const createFakeTracker = () => ({
  name: "Jira",
  verifyConnection: vi.fn(),
  verifySignIn: vi.fn(),
  stories: {
    pull: vi.fn(),
    push: vi.fn(),
    findRemoteChanges: vi.fn(),
    findOtherSquads: vi.fn(),
    checkHours: vi.fn(),
    checkPush: vi.fn(),
    discoverEmStories: vi.fn(),
    discoverStandaloneTasks: vi.fn(),
    preview: vi.fn(),
  },
  comments: { list: vi.fn(), add: vi.fn(), update: vi.fn(), remove: vi.fn() },
  sprints: { listOpen: vi.fn(), moveBatchSize: 2, moveIssues: vi.fn(), moveIssue: vi.fn(), moveToBacklog: vi.fn() },
  users: { suggestMentions: vi.fn(), search: vi.fn(), byAccountId: vi.fn() },
  delivery: { loadReport: vi.fn(), loadDetails: vi.fn(), buildWorkbook: vi.fn() },
  capacity: { openSprintHours: vi.fn() },
});

/** The shape {@link createFakeTracker} returns. */
export type FakeTracker = ReturnType<typeof createFakeTracker>;

/**
 * Make any `fetch` fail the test loudly, and keep the server logger quiet.
 * Call in `beforeEach`; `vi.unstubAllGlobals()` / `vi.restoreAllMocks()` undo it.
 */
export const isolateRouteTest = (): void => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: unknown) => {
      throw new Error(`Route test tried to reach the network: ${String(input)}`);
    }),
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
};
