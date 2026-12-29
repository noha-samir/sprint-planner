import { describe, expect, it, vi, beforeEach } from "vitest";
import { isSameJiraStatus, pickTransitionForTargetStatus } from "./statusMap";
import { firstStatusStep, pushPlannerStatusToJira } from "./syncIssueStatus";
import * as client from "./client";

describe("statusMap", () => {
  it("matches current and target status names", () => {
    expect(isSameJiraStatus("To Do", "to do")).toBe(true);
    expect(isSameJiraStatus("Testing", "UAT")).toBe(false);
  });

  it("picks transition by destination status", () => {
    const picked = pickTransitionForTargetStatus(
      [
        { id: "1", name: "Start", toStatusName: "In Progress" },
        { id: "2", name: "South", toStatusName: "Production" },
      ],
      "Production",
    );
    expect(picked?.id).toBe("2");
  });
});

describe("pushPlannerStatusToJira", () => {
  const credentials = { siteUrl: "https://test.atlassian.net", email: "a@b.co", apiToken: "x" };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("no-ops when Jira is already on the target status", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("Testing");
    const transition = vi.spyOn(client, "transitionJiraIssue");
    const result = await pushPlannerStatusToJira(credentials, "ABC-1", "Testing");
    expect(result.changed).toBe(false);
    expect(transition).not.toHaveBeenCalled();
  });

  it("transitions when a matching destination is available", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("To Do");
    vi.spyOn(client, "listJiraIssueTransitions").mockResolvedValue([
      { id: "71", name: "Start Progress", toStatusName: "In Progress" },
    ]);
    const transition = vi.spyOn(client, "transitionJiraIssue").mockResolvedValue(undefined);

    const result = await pushPlannerStatusToJira(credentials, "ABC-1", "In Progress");
    expect(result.changed).toBe(true);
    expect(transition).toHaveBeenCalledWith(credentials, "ABC-1", "71");
  });

  it("never steps into Pending Bug Fixes on the way forward", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("Ready for Testing");
    vi.spyOn(client, "listJiraIssueTransitions")
      .mockResolvedValueOnce([
        { id: "1", name: "Bugs", toStatusName: "Pending Bug Fixes" },
        { id: "2", name: "Ship", toStatusName: "Production" },
      ])
      .mockResolvedValueOnce([{ id: "3", name: "Finish", toStatusName: "Done" }]);
    const transition = vi.spyOn(client, "transitionJiraIssue").mockResolvedValue(undefined);
    const result = await pushPlannerStatusToJira(credentials, "ABC-1", "Done");
    expect(transition.mock.calls.map((call) => call[2])).toEqual(["2", "3"]);
    expect(result).toMatchObject({ changed: true, toStatus: "Done" });
  });

  it("tells the check before Push whether Jira offers a first step", () => {
    const offered = [
      { id: "1", name: "Bugs", toStatusName: "Pending Bug Fixes" },
      { id: "9", name: "Close", toStatusName: "Closed" },
    ];
    expect(firstStatusStep(offered, "Ready for Testing", "Done")).toBeNull();
    expect(firstStatusStep(offered, "Ready for Testing", "Closed")?.id).toBe("9");
    expect(firstStatusStep(offered, "Ready for Testing", "Pending Bug Fixes")?.id).toBe("1");
    expect(firstStatusStep([{ id: "4", name: "Ship", toStatusName: "Production" }], "Testing", "Done")?.id).toBe("4");
  });

  it("warns when the target status is not reachable", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("Testing");
    vi.spyOn(client, "listJiraIssueTransitions").mockResolvedValue([
      { id: "81", name: "Rejected", toStatusName: "To Do" },
    ]);
    const result = await pushPlannerStatusToJira(credentials, "ABC-1", "UAT");
    expect(result.changed).toBe(false);
    expect(result.warning).toContain("Could not move ABC-1");
  });

  it("steps To Do → In Progress → Ready for Review → Ready for Testing when there is no direct transition", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("To Do");
    vi.spyOn(client, "listJiraIssueTransitions")
      .mockResolvedValueOnce([{ id: "11", name: "Start", toStatusName: "In Progress" }])
      .mockResolvedValueOnce([
        { id: "21", name: "Review", toStatusName: "Ready for Review" },
        { id: "22", name: "Back", toStatusName: "To Do" },
      ])
      .mockResolvedValueOnce([{ id: "31", name: "Ready", toStatusName: "Ready for Testing" }]);
    const transition = vi.spyOn(client, "transitionJiraIssue").mockResolvedValue(undefined);

    const result = await pushPlannerStatusToJira(credentials, "ABC-1", "Ready for Testing");

    expect(transition.mock.calls.map((call) => call[2])).toEqual(["11", "21", "31"]);
    expect(result).toEqual({ changed: true, fromStatus: "To Do", toStatus: "Ready for Testing" });
  });

  it("sends a refused step once more with the hours Jira needs (J-1), and only when there are some", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("Testing");
    vi.spyOn(client, "listJiraIssueTransitions").mockResolvedValue([{ id: "41", name: "Stage", toStatusName: "Staging" }]);
    const transition = vi
      .spyOn(client, "transitionJiraIssue")
      .mockImplementation(async (_credentials, _key, _id, fields) => {
        if (!fields) throw new Error("customfield_12 is required.");
      });

    const result = await pushPlannerStatusToJira(credentials, "ABC-1", "Staging", { customfield_12: 3 });
    expect(transition.mock.calls.map((call) => call.slice(2))).toEqual([["41"], ["41", { customfield_12: 3 }]]);
    expect(result).toEqual({ changed: true, fromStatus: "Testing", toStatus: "Staging" });

    transition.mockClear();
    const refused = await pushPlannerStatusToJira(credentials, "ABC-1", "Staging");
    expect(transition).toHaveBeenCalledTimes(1);
    expect(refused.warning).toContain("customfield_12 is required.");
  });

  it("takes the next status on the path when Jira also offers a later one", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("To Do");
    vi.spyOn(client, "listJiraIssueTransitions")
      .mockResolvedValueOnce([
        { id: "a", name: "Start", toStatusName: "In Progress" },
        { id: "b", name: "Review", toStatusName: "Ready for Review" },
      ])
      .mockResolvedValueOnce([{ id: "c", name: "Ready", toStatusName: "Ready for Testing" }]);
    const transition = vi.spyOn(client, "transitionJiraIssue").mockResolvedValue(undefined);

    const result = await pushPlannerStatusToJira(credentials, "ABC-1", "Ready for Testing");

    expect(transition.mock.calls.map((call) => call[2])).toEqual(["a", "c"]);
    expect(result.toStatus).toBe("Ready for Testing");
    expect(result.warning).toBeUndefined();
  });

  it("warns with the status it reached when the forward path stops midway", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("To Do");
    vi.spyOn(client, "listJiraIssueTransitions")
      .mockResolvedValueOnce([{ id: "11", name: "Start", toStatusName: "In Progress" }])
      .mockResolvedValueOnce([{ id: "41", name: "Block", toStatusName: "Blocked" }]);
    vi.spyOn(client, "transitionJiraIssue").mockResolvedValue(undefined);

    const result = await pushPlannerStatusToJira(credentials, "ABC-1", "Ready for Testing");

    expect(result.changed).toBe(true);
    expect(result.toStatus).toBe("In Progress");
    expect(result.warning).toContain('Moved ABC-1 from "To Do" to "In Progress" but could not continue');
  });

  it("does not send a product status through Ready for Production on the way to To Do", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("Product Backlog");
    vi.spyOn(client, "listJiraIssueTransitions").mockResolvedValue([
      { id: "td", name: "To Do", toStatusName: "To Do" },
      { id: "rfp", name: "Hand off", toStatusName: "Ready for Production" },
    ]);
    const transition = vi.spyOn(client, "transitionJiraIssue").mockResolvedValue(undefined);

    const result = await pushPlannerStatusToJira(credentials, "ABC-1", "To Do");

    expect(transition.mock.calls.map((call) => call[2])).toEqual(["td"]);
    expect(result).toEqual({ changed: true, fromStatus: "Product Backlog", toStatus: "To Do" });
  });

  it("steps a product status through Ready for Development before To Do", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("Product Backlog");
    vi.spyOn(client, "listJiraIssueTransitions")
      .mockResolvedValueOnce([
        { id: "td", name: "To Do", toStatusName: "To Do" },
        { id: "rfd", name: "Start development", toStatusName: "Ready for Development" },
      ])
      .mockResolvedValueOnce([{ id: "td2", name: "To Do", toStatusName: "To Do" }]);
    const transition = vi.spyOn(client, "transitionJiraIssue").mockResolvedValue(undefined);

    const result = await pushPlannerStatusToJira(credentials, "ABC-1", "To Do");

    expect(transition.mock.calls.map((call) => call[2])).toEqual(["rfd", "td2"]);
    expect(result).toEqual({ changed: true, fromStatus: "Product Backlog", toStatus: "To Do" });
  });

  it("skips a transition Jira refuses and keeps going", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("Product Backlog");
    vi.spyOn(client, "listJiraIssueTransitions").mockResolvedValue([
      { id: "td", name: "To Do", toStatusName: "To Do" },
      { id: "rfd", name: "Start development", toStatusName: "Ready for Development" },
    ]);
    const transition = vi.spyOn(client, "transitionJiraIssue").mockImplementation(async (_credentials, _key, id) => {
      if (id === "rfd") throw new Error("Issue must follow the status flow");
    });

    const result = await pushPlannerStatusToJira(credentials, "ABC-1", "To Do");

    expect(transition.mock.calls.map((call) => call[2])).toEqual(["rfd", "td"]);
    expect(result).toEqual({ changed: true, fromStatus: "Product Backlog", toStatus: "To Do" });
  });

  it("keeps the furthest status Jira accepted when To Do stays out of reach", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("Product Backlog");
    vi.spyOn(client, "listJiraIssueTransitions")
      .mockResolvedValueOnce([{ id: "rfd", name: "Start development", toStatusName: "Ready for Development" }])
      .mockResolvedValueOnce([{ id: "bk", name: "Back", toStatusName: "Backlog" }]);
    vi.spyOn(client, "transitionJiraIssue").mockResolvedValue(undefined);

    const result = await pushPlannerStatusToJira(credentials, "ABC-1", "To Do");

    expect(result.changed).toBe(true);
    expect(result.toStatus).toBe("Ready for Development");
    expect(result.warning).toContain('could not continue to "To Do"');
  });

  it("moves a product status straight to To Do when Ready for Production is not offered", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("In Design");
    vi.spyOn(client, "listJiraIssueTransitions").mockResolvedValue([
      { id: "td", name: "To Do", toStatusName: "To Do" },
    ]);
    const transition = vi.spyOn(client, "transitionJiraIssue").mockResolvedValue(undefined);

    const result = await pushPlannerStatusToJira(credentials, "ABC-1", "To Do");

    expect(transition.mock.calls.map((call) => call[2])).toEqual(["td"]);
    expect(result).toEqual({ changed: true, fromStatus: "In Design", toStatus: "To Do" });
  });

  it("goes Ready for Development → To Do → In Progress when Jira has no direct transition", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("Ready for Development");
    vi.spyOn(client, "listJiraIssueTransitions")
      .mockResolvedValueOnce([
        { id: "c", name: "Cancel", toStatusName: "Cancelled" },
        { id: "bl", name: "Block", toStatusName: "Blocked" },
        { id: "bk", name: "Backlog", toStatusName: "Backlog" },
        { id: "fr", name: "Final Review", toStatusName: "Final Review" },
        { id: "td", name: "To Do", toStatusName: "To Do" },
      ])
      .mockResolvedValueOnce([{ id: "ip", name: "Start", toStatusName: "In Progress" }]);
    const transition = vi.spyOn(client, "transitionJiraIssue").mockResolvedValue(undefined);

    const result = await pushPlannerStatusToJira(credentials, "ABC-1", "In Progress");

    expect(transition.mock.calls.map((call) => call[2])).toEqual(["td", "ip"]);
    expect(result).toEqual({ changed: true, fromStatus: "Ready for Development", toStatus: "In Progress" });
  });

  it("walks Backlog all the way to Ready for Testing within the step limit", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("Backlog");
    vi.spyOn(client, "listJiraIssueTransitions")
      .mockResolvedValueOnce([{ id: "1", name: "Plan", toStatusName: "To Do" }])
      .mockResolvedValueOnce([{ id: "2", name: "Start", toStatusName: "In Progress" }])
      .mockResolvedValueOnce([{ id: "3", name: "Review", toStatusName: "Ready for Review" }])
      .mockResolvedValueOnce([{ id: "4", name: "Ready", toStatusName: "Ready for Testing" }]);
    const transition = vi.spyOn(client, "transitionJiraIssue").mockResolvedValue(undefined);

    const result = await pushPlannerStatusToJira(credentials, "ABC-1", "Ready for Testing");

    expect(transition.mock.calls.map((call) => call[2])).toEqual(["1", "2", "3", "4"]);
    expect(result.toStatus).toBe("Ready for Testing");
    expect(result.warning).toBeUndefined();
  });

  it("does not step sideways between pre-development statuses", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("Ready for Development");
    vi.spyOn(client, "listJiraIssueTransitions").mockResolvedValue([
      { id: "bk", name: "Backlog", toStatusName: "Backlog" },
      { id: "sw", name: "Story Writing", toStatusName: "Story Writing" },
    ]);
    const transition = vi.spyOn(client, "transitionJiraIssue").mockResolvedValue(undefined);

    const result = await pushPlannerStatusToJira(credentials, "ABC-1", "In Progress");

    expect(transition).not.toHaveBeenCalled();
    expect(result.warning).toContain("Could not move ABC-1");
  });

  it("steps Ready for Review toward Production through Ready for Testing, not Done", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("Ready for Review");
    vi.spyOn(client, "listJiraIssueTransitions")
      .mockResolvedValueOnce([
        { id: "c", name: "Cancel", toStatusName: "Cancelled" },
        { id: "bl", name: "Block", toStatusName: "Blocked" },
        { id: "td", name: "To Do", toStatusName: "To Do" },
        { id: "dn", name: "Done", toStatusName: "Done" },
        { id: "rt", name: "Ready", toStatusName: "Ready for Testing" },
      ])
      .mockResolvedValueOnce([{ id: "te", name: "Test", toStatusName: "Testing" }])
      .mockResolvedValueOnce([{ id: "uat", name: "UAT", toStatusName: "UAT" }])
      .mockResolvedValueOnce([{ id: "rfp", name: "Release", toStatusName: "Ready for Production" }])
      .mockResolvedValueOnce([{ id: "pr", name: "South", toStatusName: "Production" }]);
    const transition = vi.spyOn(client, "transitionJiraIssue").mockResolvedValue(undefined);

    const result = await pushPlannerStatusToJira(credentials, "ABC-80249", "Production");

    expect(transition.mock.calls.map((call) => call[2])).toEqual(["rt", "te", "uat", "rfp", "pr"]);
    expect(result).toEqual({ changed: true, fromStatus: "Ready for Review", toStatus: "Production" });
  });

  it("walks STAGING → UAT → Ready for Production → Production", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("STAGING");
    vi.spyOn(client, "listJiraIssueTransitions")
      .mockResolvedValueOnce([
        { id: "uat", name: "UAT", toStatusName: "UAT" },
        { id: "rfp", name: "Release", toStatusName: "Ready for Production" },
        { id: "td", name: "To Do", toStatusName: "To Do" },
      ])
      .mockResolvedValueOnce([{ id: "rfp2", name: "Release", toStatusName: "Ready for Production" }])
      .mockResolvedValueOnce([{ id: "pr", name: "South", toStatusName: "Production" }]);
    const transition = vi.spyOn(client, "transitionJiraIssue").mockResolvedValue(undefined);

    const result = await pushPlannerStatusToJira(credentials, "ABC-80249", "Production");

    expect(transition.mock.calls.map((call) => call[2])).toEqual(["uat", "rfp2", "pr"]);
    expect(result).toEqual({ changed: true, fromStatus: "STAGING", toStatus: "Production" });
  });

  it("does not bounce between STAGING and UAT", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("STAGING");
    vi.spyOn(client, "listJiraIssueTransitions")
      .mockResolvedValueOnce([{ id: "uat", name: "UAT", toStatusName: "UAT" }])
      .mockResolvedValue([{ id: "st", name: "Stage", toStatusName: "STAGING" }]);
    const transition = vi.spyOn(client, "transitionJiraIssue").mockResolvedValue(undefined);

    const result = await pushPlannerStatusToJira(credentials, "ABC-80249", "Production");

    expect(transition.mock.calls.map((call) => call[2])).toEqual(["uat"]);
    expect(result.toStatus).toBe("UAT");
    expect(result.warning).toContain("could not continue");
  });

  it("never steps backwards toward the target", async () => {
    vi.spyOn(client, "getJiraIssueStatusName").mockResolvedValue("Ready for Testing");
    vi.spyOn(client, "listJiraIssueTransitions").mockResolvedValue([
      { id: "r", name: "Review", toStatusName: "Ready for Review" },
    ]);
    const transition = vi.spyOn(client, "transitionJiraIssue").mockResolvedValue(undefined);

    const result = await pushPlannerStatusToJira(credentials, "ABC-1", "In Progress");

    expect(transition).not.toHaveBeenCalled();
    expect(result.warning).toContain("Could not move ABC-1");
  });
});
