import { describe, expect, it } from "vitest";
import type { Config, Resource } from "@/lib/scheduler/types";
import { capacityHoursAfterVacation, expandDateRange } from "./personCapacity";
import { personCapacitySummary, personCardResource, resolvePersonCard } from "./personCard";
import type { SquadPersonRecord } from "./squadPeopleClient";

const config: Config = {
  sprintStartDate: "2026-05-04",
  planningSunday: "2026-05-03",
  extraHolidays: [],
  hoursPerDay: 6,
  sprintWorkingDays: 10,
  theme: "ocean",
};

const person = (overrides: Partial<SquadPersonRecord> & Pick<SquadPersonRecord, "accountId" | "name">): SquadPersonRecord => ({
  borrowed: false,
  homeSquadId: "ventures",
  homeSquadName: "Ventures",
  onSquadAccess: true,
  accessSquadName: "Ventures",
  accessSquadId: "ventures",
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

describe("personCapacitySummary", () => {
  it("subtracts days off and lent hours the same way as My People", () => {
    const vacations = [{ id: "v1", startDate: "2026-05-04", endDate: "2026-05-05" }];
    const homeCapacity = capacityHoursAfterVacation(
      config,
      vacations.flatMap((v) => expandDateRange(v.startDate, v.endDate)),
    );
    const summary = personCapacitySummary({ config, vacations, lentHours: 6, takenHours: 10 });
    expect(summary.homeCapacity).toBe(homeCapacity);
    expect(summary.loadHours).toBe(16);
    expect(summary.hoursLeft).toBe(Math.max(0, homeCapacity - 16));
    expect(summary.overloadHours).toBe(0);
    expect(summary.utilizationPct).toBe(Math.round((10 / summary.devCapacityHours) * 100));
  });

  it("reports overload when taken plus lent passes capacity", () => {
    const summary = personCapacitySummary({ config, vacations: [], lentHours: 0, takenHours: 1000 });
    expect(summary.hoursLeft).toBe(0);
    expect(summary.overloadHours).toBe(1000 - summary.homeCapacity);
    expect(summary.utilizationPct).toBe(999);
  });
});
