/** Tests for the shared J-1 Jira hours rules (and the J-2 review share): reading, checks, which fields a move needs, and typed values. */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_REVIEW_ESTIMATE_PERCENT,
  EMPTY_JIRA_HOURS_RULES,
  hasJiraHoursRules,
  isSummedJiraHoursField,
  jiraHoursFieldsNeededFor,
  jiraHoursRulesErrors,
  normalizeJiraHoursRules,
  normalizeTransitionHoursValues,
  type JiraHoursRules,
} from "./jiraHoursRules";

const rules = (patch: Partial<JiraHoursRules["neededFor"]>, ids: Partial<JiraHoursRules["fieldIds"]> = {}): JiraHoursRules => ({
  fieldIds: { ...EMPTY_JIRA_HOURS_RULES.fieldIds, ...ids },
  neededFor: { ...EMPTY_JIRA_HOURS_RULES.neededFor, ...patch },
  reviewEstimatePercent: DEFAULT_REVIEW_ESTIMATE_PERCENT,
});

describe("normalizeJiraHoursRules", () => {
  it("reads nothing or garbage as no rules", () => {
    expect(normalizeJiraHoursRules(null)).toEqual(EMPTY_JIRA_HOURS_RULES);
    expect(normalizeJiraHoursRules("x")).toEqual(EMPTY_JIRA_HOURS_RULES);
    expect(normalizeJiraHoursRules({ fieldIds: 3, neededFor: [] })).toEqual(EMPTY_JIRA_HOURS_RULES);
  });

  it("trims ids and statuses, drops repeats (any case), non-text and unknown fields", () => {
    const read = normalizeJiraHoursRules({
      fieldIds: { developmentActual: " customfield_1 ", reviewTime: 5, other: "customfield_9" },
      neededFor: { reviewTime: [" Ready for Testing", "ready for testing", 7, ""], unknown: ["Done"] },
    });
    expect(read.fieldIds).toEqual({ developmentActual: "customfield_1", testingActual: "", reviewTime: "" });
    expect(read.neededFor.reviewTime).toEqual(["Ready for Testing"]);
    expect(read.neededFor).not.toHaveProperty("unknown");
  });

  it("keeps a numeric review share (one decimal) and falls back to 10% otherwise", () => {
    expect(DEFAULT_REVIEW_ESTIMATE_PERCENT).toBe(10);
    expect(normalizeJiraHoursRules({ reviewEstimatePercent: 12.345 }).reviewEstimatePercent).toBe(12.3);
    expect(normalizeJiraHoursRules({ reviewEstimatePercent: 0 }).reviewEstimatePercent).toBe(0);
    expect(normalizeJiraHoursRules({ reviewEstimatePercent: "15" }).reviewEstimatePercent).toBe(10);
    expect(normalizeJiraHoursRules({ reviewEstimatePercent: Number.NaN }).reviewEstimatePercent).toBe(10);
  });
});

describe("jiraHoursRulesErrors", () => {
  it("accepts empty rules and estimate statuses (their ids come from each squad)", () => {
    expect(jiraHoursRulesErrors(EMPTY_JIRA_HOURS_RULES)).toEqual([]);
    expect(jiraHoursRulesErrors(rules({ developmentEstimate: ["Done"] }))).toEqual([]);
  });

  it("refuses a field id that is not customfield_<number>, and statuses for a field without an id", () => {
    expect(jiraHoursRulesErrors(rules({}, { testingActual: "Testing Actual" }))).toEqual([
      "Testing Actual in Hours: use a Jira field id like customfield_10050.",
    ]);
    expect(jiraHoursRulesErrors(rules({ reviewTime: ["Ready for Testing"] }))).toEqual([
      "Review Time in Hours: set its Jira field id first.",
    ]);
  });

  it("refuses a review share outside 0 to 100", () => {
    const share = (reviewEstimatePercent: number) => jiraHoursRulesErrors({ ...rules({}), reviewEstimatePercent });
    expect(share(0)).toEqual([]);
    expect(share(100)).toEqual([]);
    expect(share(-1)).toEqual(["Expected review time: use a percentage from 0 to 100."]);
    expect(share(101)).toEqual(["Expected review time: use a percentage from 0 to 100."]);
  });
});

describe("which fields a move needs", () => {
  const set = rules(
    { developmentActual: ["Ready for Review", "Done"], reviewTime: ["ready for testing"], testingEstimate: ["Done"] },
    { developmentActual: "customfield_1", reviewTime: "customfield_3" },
  );

  it("knows when any rule is set", () => {
    expect(hasJiraHoursRules(EMPTY_JIRA_HOURS_RULES)).toBe(false);
    expect(hasJiraHoursRules(set)).toBe(true);
  });

  it("lists the fields for the statuses entered, any case, in display order", () => {
    expect(jiraHoursFieldsNeededFor(set, ["Ready for Testing"])).toEqual(["reviewTime"]);
    expect(jiraHoursFieldsNeededFor(set, ["DONE", "Ready for Review"])).toEqual(["testingEstimate", "developmentActual"]);
    expect(jiraHoursFieldsNeededFor(set, ["Testing"])).toEqual([]);
  });

  it("sums only the actual and review hours on the story", () => {
    expect(isSummedJiraHoursField("developmentActual")).toBe(true);
    expect(isSummedJiraHoursField("reviewTime")).toBe(true);
    expect(isSummedJiraHoursField("developmentEstimate")).toBe(false);
  });
});

describe("normalizeTransitionHoursValues", () => {
  it("keeps real hours for known fields on issue keys only", () => {
    expect(
      normalizeTransitionHoursValues({
        "ABC-1": { reviewTime: 1.5, developmentActual: 0, testingActual: -1, other: 2 },
        "ABC-2": { reviewTime: 1001 },
        "ABC-3": { reviewTime: "2" },
        "not-a-key": { reviewTime: 2 },
        "ABC-4": { testingActual: Number.NaN },
      }),
    ).toEqual({ "ABC-1": { reviewTime: 1.5, developmentActual: 0 } });
  });

  it("reads anything else as nothing", () => {
    expect(normalizeTransitionHoursValues(undefined)).toEqual({});
    expect(normalizeTransitionHoursValues([1, 2])).toEqual({});
  });
});
