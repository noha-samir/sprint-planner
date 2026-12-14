/** Configured story statuses (board settings): every status rule maps a name to the built-in status it behaves like. */
import { afterEach, describe, expect, it } from "vitest";
import {
  behavesLikeStatus,
  defaultStoryStatusCatalog,
  isExcludedFromSchedule,
  isHiddenByDefaultStatusFilter,
  isQcInProgressStatus,
  isTestingTaskStatus,
  normalizeTaskStatus,
  setStoryStatusCatalog,
  statusNameFor,
  storyStatusNames,
  taskStatusColorKey,
} from "./taskStatus";
import { jiraStatusForwardRank } from "@/lib/integrations/jira/statusWalk";
import { deriveParentStatusFromChildren } from "@/lib/integrations/jira/parentStatusFromChildren";

/** Default list with Testing renamed to QA, Ready for Testing to QA Ready, plus a hidden, unscheduled "Parked". */
const custom = () => [
  ...defaultStoryStatusCatalog().map((status) =>
    status.name === "Testing"
      ? { ...status, name: "QA" }
      : status.name === "Ready for Testing"
        ? { ...status, name: "QA Ready" }
        : status,
  ),
  { name: "Parked", behavesLike: "Blocked", hiddenByDefault: true, excludedFromSchedule: true },
];

afterEach(() => setStoryStatusCatalog(null));

describe("default list", () => {
  it("keeps today's names and rules", () => {
    expect(storyStatusNames()).toContain("Testing");
    expect(behavesLikeStatus("Testing")).toBe("Testing");
    expect(isExcludedFromSchedule("Production")).toBe(true);
    expect(isHiddenByDefaultStatusFilter("Backlog")).toBe(true);
    expect(isHiddenByDefaultStatusFilter("To Do")).toBe(false);
  });
});

describe("a saved list", () => {
  it("applies a renamed status's built-in rules", () => {
    setStoryStatusCatalog(custom());
    expect(isTestingTaskStatus("QA")).toBe(true);
    expect(isQcInProgressStatus("qa")).toBe(true);
    expect(taskStatusColorKey("QA")).toBe("testing");
    expect(normalizeTaskStatus("qa")).toBe("QA");
    expect(storyStatusNames()).toContain("QA");
    expect(storyStatusNames()).not.toContain("Testing");
  });

  it("uses the saved hidden and not-scheduled flags", () => {
    setStoryStatusCatalog(custom());
    expect(isHiddenByDefaultStatusFilter("Parked")).toBe(true);
    expect(isExcludedFromSchedule("Parked")).toBe(true);
    expect(isExcludedFromSchedule("Blocked")).toBe(false);
  });

  it("writes the configured name for a built-in status", () => {
    setStoryStatusCatalog(custom());
    expect(statusNameFor("Ready for Testing")).toBe("QA Ready");
    expect(statusNameFor("In Progress")).toBe("In Progress");
  });

  it("walks Jira steps and derives the parent status with the new names", () => {
    setStoryStatusCatalog(custom());
    expect(jiraStatusForwardRank("QA")).toBe(jiraStatusForwardRank("Testing"));
    expect(deriveParentStatusFromChildren(["QA", "Production"])).toBe("QA Ready");
  });

  it("goes back to the defaults with null", () => {
    setStoryStatusCatalog(custom());
    setStoryStatusCatalog(null);
    expect(isTestingTaskStatus("QA")).toBe(false);
    expect(storyStatusNames()).toContain("Testing");
  });
});
