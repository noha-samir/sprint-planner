import { describe, expect, it } from "vitest";
import type { Config, Resource, Task } from "@/lib/scheduler/types";
import {
  carriedHoursPatch,
  configForPerson,
  duplicateHomeAccounts,
  expandDateRange,
  hoursOnSquadStories,
  summarizeVacationRanges,
  summarizeVacationRangesBetween,
  summarizeVacationTotal,
  vacationWorkingDayKeys,
} from "./personCapacity";

const config: Config = {
  sprintStartDate: "2026-05-04",
  planningSunday: "2026-05-03",
  extraHolidays: ["2026-05-07"],
  hoursPerDay: 6,
  sprintWorkingDays: 10,
  theme: "ocean",
};

const be = (name: string): Resource => ({ name, type: "BE", ownershipMode: "fullyMine" });

const story = (partial: Partial<Task> & Pick<Task, "id">): Task =>
  ({
    storyName: partial.id,
    storyLink: "",
    poPriority: 1,
    feDevs: [],
    feHours: 0,
    beDevs: [],
    beHours: 0,
    androidDevs: [],
    androidHours: 0,
    iosDevs: [],
    iosHours: 0,
    needsIos: false,
    integrationHours: 0,
    qcs: [],
    qcHours: 0,
    status: "To Do",
    ...partial,
  }) as Task;

describe("duplicateHomeAccounts", () => {
  it("lists an account that is on two squads and skips one that already has a home", () => {
    const rows = [
      { accountId: "a", squadId: "one", squadName: "One", resourceName: "Ada" },
      { accountId: "a", squadId: "two", squadName: "Two", resourceName: "Ada" },
      { accountId: "b", squadId: "one", squadName: "One", resourceName: "Bea" },
      { accountId: "b", squadId: "two", squadName: "Two", resourceName: "Bea" },
    ];
    const groups = duplicateHomeAccounts(rows, new Set(["b"]));
    expect(groups).toHaveLength(1);
    expect(groups[0]?.map((row) => row.squadId)).toEqual(["one", "two"]);
  });
});

describe("vacation capacity", () => {
  it("expands a range and drops the public holiday from the person's lost days", () => {
    expect(expandDateRange("2026-05-04", "2026-05-06")).toEqual(["2026-05-04", "2026-05-05", "2026-05-06"]);
    expect(vacationWorkingDayKeys(config, ["2026-05-04", "2026-05-05", "2026-05-07", "2026-05-08"])).toEqual([
      "2026-05-04",
      "2026-05-05",
    ]);
  });

  it("counts the planning day as a day off, like the Capacity page", () => {
    const planning = { ...config, sprintStartDate: "2026-05-03", planningSunday: "2026-05-03" };
    expect(vacationWorkingDayKeys(planning, ["2026-05-03", "2026-05-04"])).toEqual(["2026-05-03", "2026-05-04"]);
  });

  it("gives the whole vacation's working days, across sprints, without weekends and holidays", () => {
    // Mon 4 May – Sun 17 May: weekends are Fri–Sat; 7 May is a holiday.
    const total = summarizeVacationTotal(config, [{ id: "long", startDate: "2026-05-04", endDate: "2026-05-17" }]);
    expect(total.workingDayKeys).toHaveLength(14 - 4 - 1);
    expect(total.hoursOff).toBe(9 * 6);
  });

  it("counts each working day once when ranges overlap", () => {
    const summary = summarizeVacationRanges(config, [
      { id: "1", startDate: "2026-05-04", endDate: "2026-05-05" },
      { id: "2", startDate: "2026-05-05", endDate: "2026-05-06" },
    ]);
    expect(summary.workingDayKeys).toEqual(["2026-05-04", "2026-05-05", "2026-05-06"]);
    expect(summary.hoursOff).toBe(18);
  });

  it("counts a working day later in the year that is outside the sprint window", () => {
    const summary = summarizeVacationRangesBetween(
      config,
      [{ id: "later", startDate: "2026-06-15", endDate: "2026-06-15" }],
      new Date(2026, 0, 1),
      new Date(2026, 11, 31, 23, 59, 59, 999),
    );
    expect(summary.workingDayKeys).toEqual(["2026-06-15"]);
    expect(summary.hoursOff).toBe(6);
    expect(summarizeVacationRanges(config, [{ id: "later", startDate: "2026-06-15", endDate: "2026-06-15" }]).workingDayKeys).toEqual([]);
  });
});

describe("hoursOnSquadStories", () => {
  it("counts only the stories passed in", () => {
    const person = be("Ada");
    const home = story({ id: "home", beDevs: ["Ada"], beHours: 8 });
    const away = story({ id: "away", beDevs: ["Ada"], beHours: 3 });
    expect(hoursOnSquadStories(person, [away], [person])).toBe(3);
    expect(hoursOnSquadStories(person, [home], [person])).toBe(8);
  });
});

describe("carriedHoursPatch", () => {
  it("moves the story's remaining hours by the difference for this person", () => {
    const person = be("Ada");
    const task = story({ id: "t", beDevs: ["Ada", "Bea"], beHours: 10, carriedFromPreviousSprint: true });
    const patch = carriedHoursPatch(task, person, [person, be("Bea")], 3);
    expect(patch?.beHours).toBe(8);
  });
});

describe("configForPerson", () => {
  it("adds that person's days off and leaves everyone else on the squad calendar", () => {
    const withOff = { ...config, personOffDays: { Ada: ["2026-05-04"] } };
    expect(configForPerson(withOff, "Ada").extraHolidays).toContain("2026-05-04");
    expect(configForPerson(withOff, "Bea").extraHolidays).toEqual(config.extraHolidays);
  });
});
