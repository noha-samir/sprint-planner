/** Capacity numbers checked against the default activity list that the migration seeds. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  activityTracksLabel,
  normalizeActivityTracks,
  normalizeReservedActivities,
  reservedActivitiesErrors,
  sortActivitiesByWhen,
} from "./activities";
import {
  defaultOneToOneDay,
  oneToOneDayOf,
  personCapacity,
  reservedActivitiesPerDay,
  reservedHours,
  reservedHoursByActivity,
  reservedHoursPerDay,
  reservedHoursPerLevel,
  reservedSharesOnWorkedDays,
  trackFromTitle,
  type CapacitySprint,
} from "./capacity";

/** The list the migration inserts, read from the migration itself so both stay in step. */
const seededActivities = () => {
  const sql = readFileSync(
    path.join(process.cwd(), "prisma/migrations/20261215100000_capacity_settings/migration.sql"),
    "utf8",
  );
  const json = sql.match(/VALUES \(1, '([\s\S]*?)'::jsonb/)?.[1];
  if (!json) throw new Error("Seed not found in the migration");
  return normalizeReservedActivities(JSON.parse(json.replace(/''/g, "'")));
};

const sprint: CapacitySprint = {
  workingDays: [
    "2026-12-13",
    "2026-12-14",
    "2026-12-15",
    "2026-12-16",
    "2026-12-17",
    "2026-12-20",
    "2026-12-21",
    "2026-12-22",
    "2026-12-23",
    "2026-12-24",
  ],
  planningDay: "2026-12-13",
  hoursPerDay: 8,
};

describe("seeded activities", () => {
  it("are valid and complete", () => {
    const activities = seededActivities();
    expect(activities).toHaveLength(19);
    expect(reservedActivitiesErrors(activities)).toEqual([]);
  });

  it("reserve the sheet's hours per level for a 10-day sprint (all-track activities)", () => {
    const perLevel = reservedHoursPerLevel(seededActivities(), sprint, 10);
    // Refinement is Backend only, so it is not in the all-track numbers.
    // Senior EMs start with the EM hours (the seed has no senior EM column).
    expect(perLevel).toEqual({ junior: 26, senior: 29, staff: 30, engineeringManager: 31.75, seniorEngineeringManager: 31.75 });
  });

  it("add track-only activities for that track", () => {
    const activities = seededActivities();
    expect(reservedHours({ level: "junior", track: "be" }, activities, sprint, 4)).toBe(27);
    expect(reservedHours({ level: "senior", track: "be" }, activities, sprint, 4)).toBe(31);
    expect(reservedHours({ level: "staff", track: "be" }, activities, sprint, 4)).toBe(31);
    expect(reservedHours({ level: "senior", track: "qa" }, activities, sprint, 4)).toBe(29);
    expect(reservedHours({ level: "junior", track: "fe" }, activities, sprint, 4)).toBe(26);
  });

  it("count the EM 1-1 per team member and standups per working day", () => {
    const activities = seededActivities();
    expect(reservedHours({ level: "engineeringManager", track: null }, activities, sprint, 4)).toBe(27.25);
    const longer = { ...sprint, workingDays: [...sprint.workingDays, "2026-12-27", "2026-12-28"] };
    // Two more days: two more standups for everyone, two more EM standups for the EM.
    expect(reservedHours({ level: "junior", track: null }, activities, longer, 4)).toBe(26.5);
    expect(reservedHours({ level: "engineeringManager", track: null }, activities, longer, 4)).toBe(28.25);
  });
});

describe("reservedHoursPerDay", () => {
  it("puts planning on the planning day, grooming and both retros on the last day, and spreads the rest", () => {
    const activities = seededActivities();
    const perDay = reservedHoursPerDay({ level: "junior", track: null }, activities, sprint, 4);
    expect(perDay["2026-12-13"]).toBe(8);
    // Last day: standup 0.25 + grooming 1 + retro 1 + squad retro 0.5 + its share of the spread hours (13.25 / 9).
    expect(perDay["2026-12-24"]).toBe(4.22);
    expect(perDay["2026-12-16"]).toBe(1.72);
    const total = Object.values(perDay).reduce((sum, hours) => sum + hours, 0);
    expect(total).toBeCloseTo(26, 1);
  });

  it("spreads planning hours when the planning day is not a working day of this sprint", () => {
    const activities = seededActivities().filter((activity) => activity.id === "sprint-planning");
    const perDay = reservedHoursPerDay({ level: "staff", track: null }, activities, { ...sprint, planningDay: "" }, 0);
    expect(Object.values(perDay)).toEqual(Array(10).fill(0.8));
  });
});

describe("personCapacity", () => {
  it("keeps remaining at 0 and moves the rest to over capacity, raising the flag", () => {
    expect(personCapacity(sprint, 30, 7, 0)).toEqual({
      available: 80,
      reserved: 30,
      vacation: 56,
      jira: 0,
      planner: 0,
      noTask: 0,
      remaining: 0,
      overCapacity: 6,
      flagged: true,
    });
  });

  it("subtracts reserved, vacation and Jira hours", () => {
    expect(personCapacity(sprint, 26, 5, 10)).toMatchObject({ remaining: 4, overCapacity: 0, flagged: false });
    expect(personCapacity(sprint, 26, 0, 54)).toMatchObject({ remaining: 0, overCapacity: 0, flagged: true });
  });
});

describe("tracks and stored data", () => {
  it("maps titles to tracks", () => {
    expect(trackFromTitle("Backend")).toBe("be");
    expect(trackFromTitle("Quality Control")).toBe("qa");
    expect(trackFromTitle("Engineering Manager")).toBeNull();
  });

  it("keeps a saved senior EM column, and gives older lists the EM hours", () => {
    const [older, newer] = normalizeReservedActivities([
      { id: "a", name: "A", hours: { engineeringManager: { hours: 2, per: "sprint" } } },
      { id: "b", name: "B", hours: { engineeringManager: { hours: 2, per: "sprint" }, seniorEngineeringManager: null } },
    ]);
    expect(older.hours.seniorEngineeringManager).toEqual({ hours: 2, per: "sprint" });
    expect(newer.hours.seniorEngineeringManager).toBeNull();
  });

  it("reads several tracks, and the single track of lists saved before", () => {
    expect(normalizeActivityTracks(["mobile", "be", "be", "odd"])).toEqual(["be", "mobile"]);
    expect(normalizeActivityTracks(undefined, "qa")).toEqual(["qa"]);
    expect(normalizeActivityTracks(undefined, "all")).toEqual([]);
    expect(normalizeActivityTracks(["be", "fe", "mobile", "qa"])).toEqual([]);
    expect(normalizeActivityTracks([], "be")).toEqual([]);
    expect(activityTracksLabel([])).toBe("All");
    expect(activityTracksLabel(["be", "mobile"])).toBe("BE + Mobile");
  });

  it("counts an activity only for the tracks it lists", () => {
    const sprint = { workingDays: ["d1", "d2", "d3"], planningDay: "d1", hoursPerDay: 8 };
    const [activity] = normalizeReservedActivities([
      { id: "r", name: "Refinement", tracks: ["be", "mobile"], hours: { junior: { hours: 2, per: "sprint" } } },
    ]);
    expect(reservedHours({ level: "junior", track: "be" }, [activity], sprint, 0)).toBe(2);
    expect(reservedHours({ level: "junior", track: "mobile" }, [activity], sprint, 0)).toBe(2);
    expect(reservedHours({ level: "junior", track: "fe" }, [activity], sprint, 0)).toBe(0);
    expect(reservedHours({ level: "junior", track: null }, [activity], sprint, 0)).toBe(0);
  });

  it("cleans unknown values and reports problems", () => {
    const [activity] = normalizeReservedActivities([
      { id: " x ", name: " Talk ", group: "odd", when: "never", hours: { junior: { hours: 1, per: "?" }, staff: 5 } },
    ]);
    expect(activity).toMatchObject({ id: "x", name: "Talk", group: "team", when: "spread", tracks: [] });
    expect(activity.hours).toEqual({
      junior: { hours: 1, per: "sprint" },
      senior: null,
      staff: null,
      engineeringManager: null,
      seniorEngineeringManager: null,
    });
    expect(normalizeReservedActivities(null)).toEqual([]);
    expect(reservedActivitiesErrors([activity, { ...activity, id: "y" }])).toEqual(["Talk is listed twice."]);
  });
});

describe("one-day activities and the order by when", () => {
  const level = { hours: 1, per: "sprint" };
  const raw = (id: string, when: string, day?: number) => ({ id, name: id, when, day, hours: { junior: level } });
  const list = normalizeReservedActivities([
    raw("talk", "spread"),
    raw("one", "oneDay", 3),
    raw("standup", "dailyExceptPlanning"),
    raw("plan", "planningDay"),
    raw("review", "lastDay"),
    raw("demo", "lastDay"),
  ]);
  const junior = { level: "junior" as const, track: null };

  it("keeps the day only for one-day activities, clamped to 1–60", () => {
    const [far, low, other] = normalizeReservedActivities([raw("a", "oneDay", 99), raw("b", "oneDay", 0), raw("c", "spread", 4)]);
    expect(far.day).toBe(60);
    expect(low.day).toBe(1);
    expect(other).not.toHaveProperty("day");
    expect(normalizeReservedActivities([{ id: "d", name: "D", when: "oneDay" }])[0].day).toBe(1);
  });

  it("orders last day, planning day, one day, daily, then spread, keeping the saved order inside a group", () => {
    expect(sortActivitiesByWhen(list).map((activity) => activity.id)).toEqual(["review", "demo", "plan", "one", "standup", "talk"]);
    expect(reservedHoursByActivity(junior, list, sprint, 0).map((row) => row.activity.id)).toEqual([
      "review",
      "demo",
      "plan",
      "one",
      "standup",
      "talk",
    ]);
  });

  it("puts a one-day activity on its working day, or on the last day when the sprint is shorter", () => {
    const byDay = reservedActivitiesPerDay(junior, list, sprint, 0);
    expect(byDay[sprint.workingDays[2]].find((item) => item.name === "one")).toMatchObject({ hours: 1, when: "oneDay" });
    const late = normalizeReservedActivities([raw("late", "oneDay", 40)]);
    const lastDay = sprint.workingDays[sprint.workingDays.length - 1];
    expect(reservedActivitiesPerDay(junior, late, sprint, 0)[lastDay]).toEqual([{ name: "late", when: "oneDay", hours: 1 }]);
  });
});

describe("1-1 day activities", () => {
  const oneToOne = normalizeReservedActivities([
    {
      id: "one-to-one",
      name: "1-1",
      when: "personDay",
      hours: { senior: { hours: 0.75, per: "sprint" }, engineeringManager: { hours: 0.75, per: "teamMember" } },
    },
  ]);
  // The test sprint starts on a Sunday; its first week's last working day is Thursday 17 Dec (day 5).
  const weekOneEnd = "2026-12-17";

  it("defaults to the last working day of the sprint's first week", () => {
    expect(defaultOneToOneDay(sprint)).toBe(weekOneEnd);
    const midWeek = { ...sprint, workingDays: sprint.workingDays.slice(3), planningDay: sprint.workingDays[3] };
    expect(defaultOneToOneDay(midWeek)).toBe("2026-12-22");
    expect(defaultOneToOneDay({ ...sprint, workingDays: ["d1", "d2", "d3"] })).toBe("d3");
    expect(defaultOneToOneDay({ ...sprint, workingDays: ["d1", "d2", "d3", "d4", "d5", "d6"] })).toBe("d5");
    expect(defaultOneToOneDay({ ...sprint, workingDays: [] })).toBeNull();
  });

  it("ends the first week before the sprint's first weekend", () => {
    // Friday–Saturday weekend. 21 Dec 2026 is a Monday, 24 Dec a Thursday, 27 Dec a Sunday.
    const days = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"];
    const weekendDays = [5, 6];
    expect(defaultOneToOneDay({ ...sprint, weekendDays })).toBe(weekOneEnd);
    expect(defaultOneToOneDay({ ...sprint, workingDays: days, planningDay: days[0], weekendDays })).toBe("2026-12-24");
    // Without the weekend the 7-day window reaches the Sunday.
    expect(defaultOneToOneDay({ ...sprint, workingDays: days, planningDay: days[0] })).toBe("2026-12-27");
    // A sprint that starts on a Thursday takes the end of the next week.
    const fromThursday = days.slice(3);
    expect(defaultOneToOneDay({ ...sprint, workingDays: fromThursday, planningDay: fromThursday[0], weekendDays })).toBe(
      "2026-12-31",
    );
    // A holiday inside the week does not end it.
    const withHoliday = days.filter((day) => day !== "2026-12-22");
    expect(defaultOneToOneDay({ ...sprint, workingDays: withHoliday, planningDay: withHoliday[0], weekendDays })).toBe(
      "2026-12-24",
    );
  });

  it("uses the chosen day number, the last day past the sprint end, or the default", () => {
    expect(oneToOneDayOf(sprint, 3)).toBe(sprint.workingDays[2]);
    expect(oneToOneDayOf(sprint, 40)).toBe(sprint.workingDays[sprint.workingDays.length - 1]);
    expect(oneToOneDayOf(sprint, null)).toBe(weekOneEnd);
    expect(oneToOneDayOf(sprint)).toBe(weekOneEnd);
  });

  it("orders 1-1-day activities after one-day ones", () => {
    const list = normalizeReservedActivities([
      { id: "a", name: "a", when: "spread" },
      { id: "b", name: "b", when: "personDay" },
      { id: "c", name: "c", when: "oneDay", day: 2 },
    ]);
    expect(sortActivitiesByWhen(list).map((activity) => activity.id)).toEqual(["c", "b", "a"]);
    expect(list[1]).not.toHaveProperty("day");
  });

  it("puts a member's 1-1 on their day, or the default day", () => {
    const chosen = reservedActivitiesPerDay({ level: "senior", track: "be", oneToOneDay: 2 }, oneToOne, sprint, 3);
    expect(chosen[sprint.workingDays[1]]).toEqual([{ name: "1-1", when: "personDay", hours: 0.75 }]);
    expect(chosen[weekOneEnd]).toEqual([]);
    const byDefault = reservedHoursPerDay({ level: "senior", track: "be" }, oneToOne, sprint, 3);
    expect(byDefault[weekOneEnd]).toBe(0.75);
  });

  it("puts the EM's per-team-member hours on each member's day, adding up members who share a day", () => {
    const em = { level: "engineeringManager" as const, track: null, teamOneToOneDays: [2, null, null] };
    const byDay = reservedActivitiesPerDay(em, oneToOne, sprint, 3);
    expect(byDay[sprint.workingDays[1]]).toEqual([{ name: "1-1", when: "personDay", hours: 0.75 }]);
    expect(byDay[weekOneEnd]).toEqual([{ name: "1-1", when: "personDay", hours: 1.5 }]);
    expect(reservedHours(em, oneToOne, sprint, 3)).toBe(2.25);
    // Without the members' days, every member is on the default day.
    expect(reservedHoursPerDay({ ...em, teamOneToOneDays: undefined }, oneToOne, sprint, 3)[weekOneEnd]).toBe(2.25);
  });

  it("drops the 1-1s that fall on the EM's day off", () => {
    const em = { level: "engineeringManager" as const, track: null, teamOneToOneDays: [2, null, null] };
    const [share] = reservedSharesOnWorkedDays(em, oneToOne, sprint, 3, new Set([weekOneEnd]));
    expect(share).toMatchObject({ hours: 2.25, droppedForDaysOff: 1.5, counted: 0.75, days: 2, daysWorked: 1 });
    expect(share).not.toHaveProperty("date");
    const [member] = reservedSharesOnWorkedDays({ level: "senior", track: "be" }, oneToOne, sprint, 3, new Set());
    expect(member).toMatchObject({ counted: 0.75, days: 1, daysWorked: 1, date: weekOneEnd });
  });
});
