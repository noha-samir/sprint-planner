import { describe, expect, it } from "vitest";
import {
  buildJiraIssueBrowseUrl,
  isJiraStoryLink,
  issueNumberFromIssueKey,
  parseJiraIssueKey,
  parseJiraIssueNumber,
  projectKeyFromIssueKey,
} from "./issueKey";

describe("parseJiraIssueKey", () => {
  it("parses bare issue keys", () => {
    expect(parseJiraIssueKey("DEF-123")).toBe("DEF-123");
  });

  it("parses browse URLs", () => {
    expect(parseJiraIssueKey("https://example.atlassian.net/browse/def-45")).toBe("DEF-45");
  });

  it("returns null for non-jira links", () => {
    expect(parseJiraIssueKey("https://example.com")).toBeNull();
  });
});

describe("isJiraStoryLink", () => {
  it("detects jira links", () => {
    expect(isJiraStoryLink("https://example.atlassian.net/browse/DEF-1")).toBe(true);
    expect(isJiraStoryLink("not-a-link")).toBe(false);
  });
});

describe("projectKeyFromIssueKey", () => {
  it("extracts project key", () => {
    expect(projectKeyFromIssueKey("DEF-99")).toBe("DEF");
  });
});

describe("issueNumberFromIssueKey", () => {
  it("extracts issue number", () => {
    expect(issueNumberFromIssueKey("DEF-99")).toBe(99);
    expect(parseJiraIssueNumber("https://example.atlassian.net/browse/DEF-1")).toBe(1);
  });
});

describe("buildJiraIssueBrowseUrl", () => {
  it("builds browse URLs from parent story links", () => {
    expect(buildJiraIssueBrowseUrl("https://example.atlassian.net/browse/DEF-1", "DEF-2")).toBe(
      "https://example.atlassian.net/browse/DEF-2",
    );
  });
});
