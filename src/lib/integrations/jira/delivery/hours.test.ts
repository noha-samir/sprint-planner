/** J-2 tests: estimated vs actual hours on the delivery report (review share, totals, over/under, roll-up, summary). */
import { describe, expect, it } from "vitest";
import {
  actualTotalHours,
  applyDeliveryDetails,
  assembleDeliveryReport,
  deliveryCardNumbers,
  detailPatchFromIssue,
  expectedReviewHours,
  expectedTotalHours,
  hoursOverEstimate,
  hoursOverEstimateText,
  reviewPercentOf,
  summarizeDeliveryRecords,
  type DeliveryIssueInput,
} from "../deliveryReport";

const issue = (key: string, overrides: Partial<DeliveryIssueInput> = {}): DeliveryIssueInput => ({
  key,
  summary: key,
  issueType: "Story",
  status: "Done",
  statusCategoryChangeDate: null,
  parentKey: null,
  parentType: null,
  parentSummary: null,
  estimatedDevelopmentHours: null,
  estimatedTestingHours: null,
  changelog: [{ created: "2026-05-02T00:00:00.000Z", toStatus: "Done" }],
  activityAt: ["2026-05-02T00:00:00.000Z"],
  sprints: [],
  comment: null,
  ...overrides,
});

const reportOf = (issues: DeliveryIssueInput[]) =>
  assembleDeliveryReport({
    mode: "released",
    from: "2026-05-01",
    to: "2026-05-31",
    issues,
    overlappingSprintIds: [],
    truncated: false,
    warnings: [],
    nowIso: "2026-05-31T00:00:00.000Z",
  });

describe("estimated and actual hours", () => {
  it("expects review as the share of the development estimate, and adds it to the estimated total", () => {
    expect(expectedReviewHours(12, 10)).toBe(1.2);
    expect(expectedReviewHours(7, 15)).toBe(1.05);
    expect(expectedReviewHours(null, 10)).toBeNull();
    expect(expectedReviewHours(8, 0)).toBe(0);
    expect(expectedTotalHours({ estimatedDevelopmentHours: 10, estimatedTestingHours: 4 }, 10)).toBe(15);
    expect(expectedTotalHours({ estimatedDevelopmentHours: null, estimatedTestingHours: 4 }, 10)).toBe(4);
    expect(expectedTotalHours({ estimatedDevelopmentHours: null, estimatedTestingHours: null }, 10)).toBeNull();
  });

  it("adds dev, test and review actuals; all empty stays empty", () => {
    expect(actualTotalHours({ actualDevelopmentHours: 6, actualTestingHours: 2.5, actualReviewHours: 1 })).toBe(9.5);
    expect(actualTotalHours({ actualDevelopmentHours: null, actualTestingHours: 3, actualReviewHours: null })).toBe(3);
    expect(actualTotalHours({})).toBeNull();
  });

  it("shows actual minus estimated as over or under", () => {
    expect(hoursOverEstimate(10, 12.5)).toBe(2.5);
    expect(hoursOverEstimate(10, 7)).toBe(-3);
    expect(hoursOverEstimate(null, 7)).toBeNull();
    expect(hoursOverEstimate(10, null)).toBeNull();
    expect(hoursOverEstimateText(2.5)).toBe("+2.5 h over");
    expect(hoursOverEstimateText(-3)).toBe("\u22123 h under");
    expect(hoursOverEstimateText(0)).toBe("On estimate");
    expect(hoursOverEstimateText(null)).toBe("-");
  });

  it("uses the report's review share, or 10% for a report without one", () => {
    expect(reviewPercentOf({ reviewEstimatePercent: 20 })).toBe(20);
    expect(reviewPercentOf({})).toBe(10);
    expect(reviewPercentOf(null)).toBe(10);
  });
});

describe("report rows and totals", () => {
  it("carries each ticket's actual hours and totals them once (a child under a listed parent is skipped)", () => {
    const report = reportOf([
      issue("ABC-1", { estimatedDevelopmentHours: 10, actualDevelopmentHours: 11, actualTestingHours: 3, actualReviewHours: 1 }),
      issue("ABC-2", { estimatedDevelopmentHours: 5, actualDevelopmentHours: 4 }),
      issue("ABC-3", { estimatedDevelopmentHours: 2 }),
    ]);
    const first = report.records.find((record) => record.key === "ABC-1");
    expect(first).toMatchObject({ actualDevelopmentHours: 11, actualTestingHours: 3, actualReviewHours: 1 });
    expect(report.records.find((record) => record.key === "ABC-3")).toMatchObject({
      actualDevelopmentHours: null,
      actualTestingHours: null,
      actualReviewHours: null,
    });
    const summary = summarizeDeliveryRecords(report.records);
    expect(summary).toMatchObject({ totalActualDevelopmentHours: 15, totalActualTestingHours: 3, totalActualReviewHours: 1 });
    const withChild = summarizeDeliveryRecords([
      ...report.records,
      { ...report.records[0], key: "ABC-9", parentKey: "ABC-1", actualDevelopmentHours: 50 },
    ]);
    expect(withChild.totalActualDevelopmentHours).toBe(15);
    const cards = deliveryCardNumbers(report.records, summary, 20);
    expect(cards).toMatchObject({
      estimatedDevHours: 17,
      estimatedReviewHours: 3.4,
      totalEstimatedHours: 20.4,
      actualDevHours: 15,
      actualTestHours: 3,
      actualReviewHours: 1,
      totalActualHours: 19,
    });
  });

  it("rolls actual hours up from the squad's children when the ticket's own field is empty", () => {
    const story = issue("ABC-1", { estimatedDevelopmentHours: 8, actualTestingHours: 2 });
    const patch = detailPatchFromIssue(story, "2026-05-01", "2026-05-31", "2026-05-31T00:00:00.000Z", new Set(), [], [
      { key: "ABC-1", parentKey: null, development: 8, testing: null, developmentActual: null, testingActual: 2, review: null },
      { key: "ABC-2", parentKey: "ABC-1", development: 5, testing: null, developmentActual: 6, testingActual: 9, review: 0.5 },
      { key: "ABC-3", parentKey: "ABC-1", development: 3, testing: null, developmentActual: 2.5, testingActual: null, review: 0.25 },
    ]);
    expect(patch).toMatchObject({
      estimatedDevelopmentHours: 8,
      actualDevelopmentHours: 8.5,
      actualTestingHours: 2,
      actualReviewHours: 0.75,
    });
    const listed = reportOf([issue("ABC-1", { estimatedDevelopmentHours: 8 })]);
    const applied = applyDeliveryDetails(listed.records, [patch]);
    expect(applied.records[0]).toMatchObject({ actualDevelopmentHours: 8.5, actualReviewHours: 0.75 });
    expect(applied.summary.totalActualDevelopmentHours).toBe(8.5);
  });
});
