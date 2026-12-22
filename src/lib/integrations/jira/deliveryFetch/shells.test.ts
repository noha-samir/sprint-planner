/** J-2 tests: the delivery search asks Jira for the estimate and actual hours fields and reads them onto each shell. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { searchJqlIssues } from "../jiraSearch";
import { NO_DELIVERY_HOURS_FIELDS, searchShells } from "./shells";

vi.mock("../jiraSearch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../jiraSearch")>()),
  searchJqlIssues: vi.fn(),
}));

const credentials = { email: "dev-a@example.com", apiToken: "token", siteUrl: "https://e2e-fake-jira.atlassian.net" };

const FIELDS = {
  developmentEstimate: "customfield_101",
  testingEstimate: "customfield_102",
  developmentActual: "customfield_201",
  testingActual: "customfield_202",
  reviewTime: "customfield_203",
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(searchJqlIssues).mockResolvedValue([
    {
      key: "ABC-1",
      fields: {
        summary: "Pay screen",
        issuetype: { name: "Story" },
        status: { name: "Production" },
        customfield_101: 8,
        customfield_102: 3,
        customfield_201: 9.5,
        customfield_202: null,
        customfield_203: 1,
      },
    },
  ] as never);
});

describe("searchShells hours", () => {
  it("requests every set hours field once and reads estimates and actuals", async () => {
    const { shells } = await searchShells(credentials, "project = ABC", FIELDS);
    const requested = vi.mocked(searchJqlIssues).mock.calls[0][3]?.fields ?? [];
    expect(requested).toEqual(expect.arrayContaining(Object.values(FIELDS)));
    expect(shells[0]).toMatchObject({
      key: "ABC-1",
      estimatedDevelopmentHours: 8,
      estimatedTestingHours: 3,
      actualDevelopmentHours: 9.5,
      actualTestingHours: null,
      actualReviewHours: 1,
    });
  });

  it("reads no hours when no field is set (actual fields not set up yet)", async () => {
    const { shells } = await searchShells(credentials, "project = ABC", NO_DELIVERY_HOURS_FIELDS);
    const requested = vi.mocked(searchJqlIssues).mock.calls[0][3]?.fields ?? [];
    expect(requested).not.toContain("customfield_201");
    expect(shells[0]).toMatchObject({
      estimatedDevelopmentHours: null,
      actualDevelopmentHours: null,
      actualTestingHours: null,
      actualReviewHours: null,
    });
  });
});
