import { describe, expect, it } from "vitest";
import type { Resource } from "@/lib/scheduler/types";
import { personCardResource, resolvePersonCard } from "./personCard";
import type { SquadPersonRecord } from "./squadPeopleClient";

const person = (overrides: Partial<SquadPersonRecord> & Pick<SquadPersonRecord, "accountId" | "name">): SquadPersonRecord => ({
  borrowed: false,
  homeSquadId: "north",
  homeSquadName: "North",
  onSquadAccess: true,
  accessSquadName: "North",
  accessSquadId: "north",
  accessRole: "reviewer",
  hasAccessProfile: true,
  accessTitle: "Backend",
  jiraSynced: true,
  jiraSyncError: null,
  tracked: true,
  lentHours: 0,
  vacations: [],
  ...overrides,
});

const row = (name: string, extra: Partial<Resource> = {}): Resource => ({ name, type: "BE", ...extra });

describe("resolvePersonCard", () => {
  const ada = person({ accountId: "acct-ada", name: "Ada Lovelace" });
  const people = [ada, person({ accountId: "acct-bob", name: "Bob Stone", accessTitle: "Frontend" })];

  it("finds the profile and board row by account id even when the names differ", () => {
    const board = [row("Ada L.", { jiraAccountId: "acct-ada" })];
    const result = resolvePersonCard({ accountId: "acct-ada" }, people, board);
    expect(result.person).toBe(ada);
    expect(result.resource?.name).toBe("Ada L.");
  });

  it("goes from a dashboard label through the board row to the profile", () => {
    const board = [row("Ada L.", { jiraAccountId: "acct-ada", nickname: "Ada" })];
    const result = resolvePersonCard({ label: "Ada" }, people, board);
    expect(result.person).toBe(ada);
    expect(result.resource?.name).toBe("Ada L.");
  });

  it("matches the profile by name when the board has no row for that person", () => {
    const result = resolvePersonCard({ label: "Bob Stone" }, people, []);
    expect(result.person?.accountId).toBe("acct-bob");
    expect(result.resource).toBeNull();
  });

  it("finds a board row by the profile name when the row has no account id yet", () => {
    const result = resolvePersonCard({ accountId: "acct-ada" }, people, [row("ada lovelace")]);
    expect(result.resource?.name).toBe("ada lovelace");
  });

  it("returns nothing for a label that is not a person", () => {
    expect(resolvePersonCard({ label: "Unassigned" }, people, [row("Ada Lovelace")])).toEqual({
      person: null,
      resource: null,
    });
  });
});

describe("personCardResource", () => {
  it("keeps a real board row", () => {
    const board = row("Ada", { jiraAccountId: "acct-ada" });
    expect(personCardResource(null, board)).toBe(board);
  });

  it("builds a stand-in row from the profile title when the board has none", () => {
    const bob = person({ accountId: "acct-bob", name: "Bob", accessTitle: "Frontend" });
    expect(personCardResource(bob, null)).toEqual({ name: "Bob", type: "FE", jiraAccountId: "acct-bob" });
  });

  it("returns null when there is neither", () => {
    expect(personCardResource(null, null)).toBeNull();
  });
});
