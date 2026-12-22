import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  apiRequest,
  expectApiError,
  expectNoLeak,
  HOME_SQUAD,
  internalError,
  isolateRouteTest,
  oversizedRequest,
  rolesExcept,
  sessionFor,
  setSession,
  TEST_TRACKER_CREDENTIALS,
  testRegistry,
  type FakeTracker,
} from "@/test/routeTestUtils";
import { readAccessRegistry } from "@/lib/access/registry";
import { requireJiraApiCredentials } from "@/lib/authz/sessionJiraCredentials";
import { getTracker, readSquadJiraConfig } from "@/lib/tracker";
import { defaultSquadJiraConfig } from "@/lib/tracker/shared";
import { EMPTY_JIRA_HOURS_RULES } from "@/lib/settings/jiraHoursRules";
import { readJiraHoursRules } from "@/lib/settings/jiraHoursRulesStore";
import { GET, POST } from "./route";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/registry")>()),
  readAccessRegistry: vi.fn(),
}));
vi.mock("@/lib/authz/sessionJiraCredentials", () => ({ requireJiraApiCredentials: vi.fn() }));
vi.mock("@/lib/settings/jiraHoursRulesStore", () => ({ readJiraHoursRules: vi.fn() }));
vi.mock("@/lib/tracker", async (importOriginal) => {
  const tracker = (await import("@/test/routeTestUtils")).createFakeTracker();
  return {
    ...(await importOriginal<typeof import("@/lib/tracker")>()),
    getTracker: () => tracker,
    readSquadJiraConfig: vi.fn(),
  };
});

const tracker = getTracker() as unknown as FakeTracker;
const config = defaultSquadJiraConfig();
const report = { from: "2026-11-01", to: "2026-11-30", records: [], summary: { total: 0 } };
const hoursRules = {
  ...EMPTY_JIRA_HOURS_RULES,
  fieldIds: { developmentActual: "customfield_1", testingActual: "customfield_2", reviewTime: "customfield_3" },
  reviewEstimatePercent: 15,
};
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const get = (query = "") => GET(apiRequest(`/api/tracker/delivery${query}`));

beforeEach(() => {
  vi.resetAllMocks();
  isolateRouteTest();
  vi.mocked(readAccessRegistry).mockResolvedValue(testRegistry());
  vi.mocked(requireJiraApiCredentials).mockResolvedValue(TEST_TRACKER_CREDENTIALS);
  vi.mocked(readSquadJiraConfig).mockResolvedValue(config);
  vi.mocked(readJiraHoursRules).mockResolvedValue(hoursRules);
  tracker.delivery.loadReport.mockResolvedValue(report);
  tracker.delivery.loadDetails.mockResolvedValue([{ key: "NOR-1" }]);
  tracker.delivery.buildWorkbook.mockResolvedValue(Buffer.from("xlsx-bytes"));
});

describe("GET /api/tracker/delivery", () => {
  it.each([null, ...rolesExcept("em", "super_admin")])("refuses %s (Delivery is for EMs and super admins)", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await get(), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(tracker.delivery.loadReport).not.toHaveBeenCalled();
  });

  it.each(["em", "super_admin"] as const)("returns the list report to a %s", async (role) => {
    setSession(sessionFor(role));
    const res = await get("?mode=released&preset=last-3-months");
    expect(await res.json()).toEqual({ ...report, siteUrl: TEST_TRACKER_CREDENTIALS.siteUrl });
    expect(readSquadJiraConfig).toHaveBeenCalledWith(HOME_SQUAD);
    expect(tracker.delivery.loadReport).toHaveBeenCalledWith(TEST_TRACKER_CREDENTIALS, config, {
      mode: "released",
      preset: "last-3-months",
      from: null,
      to: null,
      listOnly: true,
      hoursRules,
    });
  });

  it("downloads the report as an Excel file", async () => {
    setSession(sessionFor("em"));
    const res = await get("?format=xlsx");
    expect(res.headers.get("Content-Type")).toBe(XLSX);
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="delivery-2026-11-01-to-2026-11-30.xlsx"');
    expect(Buffer.from(await res.arrayBuffer()).toString()).toBe("xlsx-bytes");
    expect(tracker.delivery.loadReport.mock.calls[0][2]).toMatchObject({ listOnly: false });
  });

  it("loads details only for plain issue keys", async () => {
    setSession(sessionFor("em"));
    const res = await get("?phase=details&from=2026-11-01&to=2026-11-30&keys=nor-1,NOR-2%22%20OR%20x,BAD&sprintIds=12,abc,-3");
    expect(await res.json()).toEqual({ patches: [{ key: "NOR-1" }] });
    expect(tracker.delivery.loadDetails).toHaveBeenCalledWith(TEST_TRACKER_CREDENTIALS, config, ["NOR-1"], "2026-11-01", "2026-11-30", [12], hoursRules);
  });

  it.each([
    ["an unknown mode", "?mode=everything", "Unknown delivery period."],
    ["an unknown preset", "?preset=forever", "Unknown delivery period."],
    ["a bad date", "?from=2026/11/01", "Dates must be yyyy-MM-dd."],
    ["details without keys", "?phase=details&from=2026-11-01&to=2026-11-30&keys=", "Details need a date range and issue keys."],
    ["details without dates", "?phase=details&keys=NOR-1", "Details need a date range and issue keys."],
  ])("answers 400 for %s", async (_label, query, message) => {
    setSession(sessionFor("em"));
    const body = await expectApiError(await get(query), 400);
    expect(body.error).toBe(message);
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("em"));
    tracker.delivery.loadReport.mockRejectedValue(internalError());
    await expectNoLeak(await get(), "Failed to build the delivery report.");
  });
});

describe("POST /api/tracker/delivery (export the rows on screen)", () => {
  const post = (body: unknown) => POST(apiRequest("/api/tracker/delivery", { method: "POST", body }));

  it.each([null, ...rolesExcept("em", "super_admin")])("refuses %s", async (role) => {
    setSession(role ? sessionFor(role) : null);
    await expectApiError(await post(report), role ? 403 : 401, role ? "FORBIDDEN" : "UNAUTHENTICATED");
    expect(tracker.delivery.buildWorkbook).not.toHaveBeenCalled();
  });

  it("builds the Excel file from the posted rows without calling the tracker again", async () => {
    setSession(sessionFor("em"));
    const res = await post(report);
    expect(res.headers.get("Content-Type")).toBe(XLSX);
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="delivery-2026-11-01-to-2026-11-30.xlsx"');
    expect(tracker.delivery.buildWorkbook).toHaveBeenCalledWith(report);
    expect(requireJiraApiCredentials).not.toHaveBeenCalled();
    expect(tracker.delivery.loadReport).not.toHaveBeenCalled();
  });

  it.each([
    ["no records", { from: "2026-11-01", to: "2026-11-30", summary: {} }],
    ["a date that could break the filename", { ...report, to: '2026-11-30"; x="' }],
  ])("answers 400 for %s", async (_label, body) => {
    setSession(sessionFor("em"));
    const res = await expectApiError(await post(body), 400);
    expect(res.error).toBe("The report to export is missing.");
  });

  it("hides internal error text", async () => {
    setSession(sessionFor("em"));
    tracker.delivery.buildWorkbook.mockRejectedValue(internalError());
    await expectNoLeak(await post(report), "Failed to export the delivery report.");
  });
});

describe("POST /api/tracker/delivery (body size)", () => {
  it("answers 413 for an export over 4 MB", async () => {
    setSession(sessionFor("em"));
    const req = oversizedRequest("/api/tracker/delivery", "POST", 4 * 1024 * 1024 + 1);
    await expectApiError(await POST(req), 413);
    expect(tracker.delivery.buildWorkbook).not.toHaveBeenCalled();
  });
});
