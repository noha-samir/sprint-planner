import { describe, expect, it } from "vitest";
import { formatJiraStatusJumpWarning, jiraStatusJump } from "./statusWalk";

describe("jiraStatusJump", () => {
  it("treats Ready for Review → Production as a jump", () => {
    expect(jiraStatusJump("Ready for Review", "Production")).toEqual({
      fromStatus: "Ready for Review",
      toStatus: "Production",
    });
  });

  it("leaves a single forward step alone", () => {
    expect(jiraStatusJump("In Progress", "Ready for Review")).toBeNull();
    expect(jiraStatusJump("Ready for Production", "Production")).toBeNull();
  });

  it("treats a product status moving to To Do as a walk", () => {
    expect(jiraStatusJump("Product Backlog", "To Do")).toEqual({
      fromStatus: "Product Backlog",
      toStatus: "To Do",
    });
  });

  it("leaves same, backward, and off-path statuses alone", () => {
    expect(jiraStatusJump("Production", "Production")).toBeNull();
    expect(jiraStatusJump("Ready for Testing", "In Progress")).toBeNull();
    expect(jiraStatusJump("Done", "Production")).toBeNull();
    expect(jiraStatusJump("Ready for Review", "Cancelled")).toBeNull();
  });
});

describe("formatJiraStatusJumpWarning", () => {
  it("asks to accept the jump and names each story", () => {
    const message = formatJiraStatusJumpWarning([
      { storyName: "Live tracking", fromStatus: "Ready for Review", toStatus: "Production" },
    ]);
    expect(message).toContain("walk through each status in between");
    expect(message).toContain("• Live tracking — Ready for Review → Production");
  });

  it("tells the user a product status will step through the workflow", () => {
    const message = formatJiraStatusJumpWarning([
      { storyName: "Pay screen", fromStatus: "Product Backlog", toStatus: "To Do" },
    ]);
    expect(message).toContain("Ready for Development, then To Do");
    expect(message).toContain("last status Jira accepted");
    expect(message).toContain("• Pay screen — Product Backlog → To Do");
  });

  it("returns null when nothing jumps", () => {
    expect(formatJiraStatusJumpWarning([])).toBeNull();
  });
});
