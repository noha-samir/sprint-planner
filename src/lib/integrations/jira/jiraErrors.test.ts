/** Tests for turning Jira error bodies into short, safe messages. */
import { describe, expect, it } from "vitest";
import { jiraErrorReasons, jiraWriteErrorMessage, publicJiraErrorMessage } from "./jiraErrors";

describe("jiraErrorReasons", () => {
  it("reads errorMessages and per-field errors, naming plain fields only", () => {
    const body = JSON.stringify({
      errorMessages: ["You do not have permission to edit this issue."],
      errors: { customfield_10200: "Release type is required.", assignee: "User cannot be assigned." },
    });
    expect(jiraErrorReasons(body)).toEqual([
      "You do not have permission to edit this issue.",
      "Release type is required.",
      "assignee: User cannot be assigned.",
    ]);
  });

  it("drops duplicates, cuts long reasons and keeps at most four", () => {
    const long = "x".repeat(400);
    const body = JSON.stringify({ errorMessages: ["A", "A", long, "B", "C", "D"] });
    const reasons = jiraErrorReasons(body);
    expect(reasons).toHaveLength(4);
    expect(reasons[0]).toBe("A");
    expect(reasons[1]).toHaveLength(200);
  });

  it("returns nothing for a body that is not Jira's error JSON", () => {
    expect(jiraErrorReasons("<html>oops</html>")).toEqual([]);
    expect(jiraErrorReasons("null")).toEqual([]);
    expect(jiraErrorReasons(JSON.stringify({ other: 1 }))).toEqual([]);
  });
});

describe("jiraWriteErrorMessage", () => {
  const response = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

  it("adds Jira's reasons to a validation failure", async () => {
    const message = await jiraWriteErrorMessage(
      response(400, { errors: { customfield_1: "Release type is required." } }),
      "Failed to update ABC-1",
    );
    expect(message).toBe("Failed to update ABC-1 — Release type is required.");
  });

  it("keeps the safe message for other failures", async () => {
    expect(await jiraWriteErrorMessage(response(403, { errorMessages: ["secret detail"] }), "Failed")).toBe(
      publicJiraErrorMessage(403, "Failed"),
    );
    expect(await jiraWriteErrorMessage(response(400, {}), "Failed to create Jira subtask")).toBe(
      "Failed to create Jira subtask",
    );
  });
});
