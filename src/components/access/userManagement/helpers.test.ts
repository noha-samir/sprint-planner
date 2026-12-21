/** Tests for the Add person form's missing-fields message. */
import { describe, expect, it } from "vitest";
import type { AccessPersonDraft } from "@/components/access/AccessPersonModal";
import { joinWithAnd, missingPersonFields } from "./helpers";

const filled: AccessPersonDraft = {
  email: "dev.a@example.com",
  jiraDisplayName: "Dev A",
  title: "Backend",
  homeSquadId: "squad-b",
  followSquadIds: [],
  noHome: false,
  superAdmin: false,
  plannerAccess: true,
};
const homeState = { semNoHome: false, borrowOnly: false, credentialSquad: "squad-b", mustPickAccount: false };

describe("missingPersonFields", () => {
  it("is empty when everything required is filled in", () => {
    expect(missingPersonFields(filled, homeState)).toEqual([]);
  });

  it("names each empty field in form order", () => {
    const draft = { ...filled, email: "dev.a", jiraDisplayName: " ", title: "" as const, homeSquadId: "" };
    expect(missingPersonFields(draft, { ...homeState, credentialSquad: "" })).toEqual([
      "a valid email",
      "the Jira name",
      "a title",
      "a home squad",
    ]);
  });

  it("asks for a follow-up squad when the title has no home squad", () => {
    const draft = { ...filled, homeSquadId: "" };
    expect(missingPersonFields(draft, { ...homeState, semNoHome: true, borrowOnly: true, credentialSquad: "" })).toEqual(
      ["at least one follow-up squad"],
    );
  });

  it("does not need a home squad for a borrow-only person, but needs a squad to reach Jira", () => {
    const draft = { ...filled, homeSquadId: "", noHome: true };
    expect(missingPersonFields(draft, { ...homeState, borrowOnly: true })).toEqual([]);
    expect(missingPersonFields(draft, { ...homeState, borrowOnly: true, credentialSquad: "" })).toEqual([
      "a squad whose Jira connection checks the name",
    ]);
  });

  it("asks to pick a Jira account when several match", () => {
    expect(missingPersonFields(filled, { ...homeState, mustPickAccount: true })).toEqual([
      "the Jira account (pick one below)",
    ]);
  });
});

describe("joinWithAnd", () => {
  it("joins with commas and a final and", () => {
    expect(joinWithAnd([])).toBe("");
    expect(joinWithAnd(["a"])).toBe("a");
    expect(joinWithAnd(["a", "b"])).toBe("a and b");
    expect(joinWithAnd(["a", "b", "c"])).toBe("a, b and c");
  });
});
