/** The Capacity page's per-person rows and squad totals. */
import { describe, expect, it } from "vitest";
import type { ReservedActivity } from "./activities";
import type { CapacitySprint } from "./capacity";
import {
  buildSquadCapacity,
  capacitySprintFromConfig,
  daysOffAfterSprint,
  storyHoursByPerson,
  type CapacityRosterPerson,
} from "./squadCapacity";
import type { Config } from "@/lib/scheduler/types";

const sprint: CapacitySprint = {
  workingDays: ["2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-20", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"],
  planningDay: "2026-12-13",
  hoursPerDay: 8,
};

const all = (hours: number) => ({ hours, per: "sprint" as const });
const activities: ReservedActivity[] = [
  {
    id: "planning",
    name: "Planning",
    group: "ceremony",
    tracks: [],
    when: "planningDay",
    notes: "",
    hours: { junior: all(8), senior: all(8), staff: all(8), engineeringManager: all(8), seniorEngineeringManager: null },
  },
  {
    id: "one-to-one",
    name: "1-1",
    group: "team",
    tracks: [],
    when: "spread",
    notes: "",
    hours: { junior: all(1), senior: all(1), staff: all(1), engineeringManager: { hours: 1, per: "teamMember" }, seniorEngineeringManager: null },
  },
  {
    id: "monitor",
    name: "Monitor",
    group: "team",
    tracks: ["be"],
    when: "spread",
    notes: "",
    hours: { junior: all(2), senior: null, staff: null, engineeringManager: null, seniorEngineeringManager: null },
  },
];

const person = (overrides: Partial<CapacityRosterPerson> & { accountId: string }): CapacityRosterPerson => ({
  name: overrides.accountId,
  borrowed: false,
  homeSquadName: "North",
  accessTitle: "Backend",
  level: "junior",
  vacations: [],
  ...overrides,
});

describe("buildSquadCapacity", () => {
  const people = [
    person({ accountId: "be", name: "Avery", vacations: [{ id: "v", startDate: "2026-12-16", endDate: "2026-12-19" }] }),
    person({ accountId: "fe", name: "Blake", accessTitle: "Frontend", level: "senior" }),
    person({ accountId: "em", name: "Casey", accessTitle: "Engineering Manager", level: "engineeringManager" }),
    person({ accountId: "new", name: "Drew", level: null }),
    person({ accountId: "pm", name: "Emery", accessTitle: "Product Manager", level: null }),
    person({ accountId: "gone", name: "Finley", removed: true }),
    person({ accountId: "guest", name: "Gray", borrowed: true, homeSquadName: "South" }),
  ];
  const result = buildSquadCapacity(sprint, people, activities, { be: 50, fe: 20, guest: 7 }, [
    { squadId: "south", squadName: "South", hoursByAccount: { fe: 15, stranger: 3 } },
  ]);

  it("counts leveled home people, leaves out managers' teams, PMs and removed people", () => {
    expect(result.rows.map((row) => row.name)).toEqual(["Avery", "Blake", "Casey", "Drew"]);
    expect(result.teamMembers).toBe(2);
  });

  it("works out each person's hours, with vacation in the sprint and lent hours", () => {
    const [avery, blake, casey, drew] = result.rows;
    // Avery: 8 + 1 + 2 (BE) reserved, 2 vacation days (16th and 17th; the 18th and 19th are not working days here).
    // The 3 spread hours fall 1/9 on each day after planning, so the 2 days off also drop 2/9 of them: 11 − 0.67.
    expect(avery).toMatchObject({ vacationDays: 2, jiraHere: 50, lent: [] });
    expect(avery.capacity).toMatchObject({ reserved: 10.33, vacation: 16, jira: 50, remaining: 3.67, overCapacity: 0, flagged: false });
    // Blake: 9 reserved; 20 here + 15 lent to South.
    expect(blake.lent).toEqual([{ squadName: "South", hours: 15 }]);
    expect(blake.capacity).toMatchObject({ reserved: 9, jira: 35, remaining: 36 });
    // Casey (EM): 8 + 1 × 2 team members.
    expect(casey.capacity).toMatchObject({ reserved: 10, remaining: 70 });
    expect(drew.capacity).toBeNull();
  });

  it("lists borrowed people with their hours here, and adds up the squad", () => {
    expect(result.borrowed).toEqual([{ accountId: "guest", name: "Gray", homeSquadName: "South", jiraHere: 7, plannerHere: 0 }]);
    expect(result.totals).toEqual({
      members: 3,
      available: 240,
      reserved: 29.33,
      vacation: 16,
      jira: 85,
      planner: 0,
      noTask: 0,
      remaining: 109.67,
      overCapacity: 0,
      flagged: 0,
      needsLevel: 1,
    });
  });

  it("drops the meetings of a day off, so a day off on the planning day costs one day, not two", () => {
    const off = buildSquadCapacity(
      sprint,
      [person({ accountId: "be", name: "Avery", vacations: [{ id: "v", startDate: "2026-12-13", endDate: "2026-12-13" }] })],
      activities,
      {},
      [],
    );
    // Without the day off: 8 planning + 3 spread = 11 reserved. Off on the planning day: only the 3 spread hours stay.
    expect(off.rows[0].capacity).toMatchObject({ reserved: 3, vacation: 8, remaining: 69 });
    // The breakdown shows the planning-day meetings dropped, and adds up to the reserved hours.
    const breakdown = off.rows[0].reservedBreakdown;
    expect(breakdown.find((share) => share.when === "planningDay")).toMatchObject({ droppedForDaysOff: 8, counted: 0 });
    expect(breakdown.reduce((sum, share) => sum + share.counted, 0)).toBeCloseTo(3, 2);
    expect(breakdown.find((share) => share.when === "planningDay")).toMatchObject({ days: 1, daysWorked: 0 });
    // Day by day: the planning day is off (no meetings, nothing free) and the free hours add up to what is left.
    const days = off.rows[0].days;
    expect(days).toHaveLength(sprint.workingDays.length);
    expect(days[0]).toMatchObject({ date: "2026-12-13", off: true, planning: true, meetings: 0, free: 0, activities: [] });
    expect(days.at(-1)).toMatchObject({ last: true, off: false });
    expect(days.reduce((sum, day) => sum + day.free, 0)).toBeCloseTo(69, 1);
    expect(days.reduce((sum, day) => sum + day.meetings, 0)).toBeCloseTo(3, 1);
  });

  it("takes planner estimates off what is left, apart from Jira hours, and never for managers", () => {
    const planned = buildSquadCapacity(
      sprint,
      [
        person({ accountId: "be", name: "Avery" }),
        person({ accountId: "em", name: "Casey", accessTitle: "Engineering Manager", level: "engineeringManager" }),
      ],
      activities,
      { be: 10 },
      [],
      {
        Avery: { hours: 12, stories: [{ taskId: "s1", storyName: "Sample", storyKey: null, role: "be", hours: 12 }] },
        Casey: { hours: 5, stories: [] },
      },
    );
    const [avery, casey] = planned.rows;
    expect(avery).toMatchObject({ jiraHere: 10, plannerHere: 12 });
    // 80 available − 11 reserved − 10 Jira − 12 planner.
    expect(avery.capacity).toMatchObject({ jira: 10, planner: 12, remaining: 47 });
    expect(casey).toMatchObject({ plannerHere: 0, plannerStories: [] });
    expect(planned.totals.planner).toBe(12);
  });

  it("counts reserved activities only for engineering managers and senior EMs, never Jira", () => {
    const managers = buildSquadCapacity(
      sprint,
      [
        person({ accountId: "em", name: "Casey", accessTitle: "Engineering Manager", level: "engineeringManager" }),
        person({ accountId: "sem", name: "Harper", accessTitle: "Senior Engineering Manager", level: "seniorEngineeringManager" }),
      ],
      activities,
      { em: 40, sem: 12 },
      [{ squadId: "south", squadName: "South", hoursByAccount: { em: 9 } }],
    );
    const [casey, harper] = managers.rows;
    expect(casey).toMatchObject({ jiraHere: 0, jiraIgnored: true, lent: [] });
    expect(casey.capacity).toMatchObject({ jira: 0 });
    expect(harper).toMatchObject({ jiraHere: 0, jiraIgnored: true });
    expect(harper.capacity).toMatchObject({ jira: 0 });
  });

  it("raises the flag at zero remaining and moves the rest to over capacity", () => {
    const flagged = buildSquadCapacity(sprint, [person({ accountId: "be" })], activities, { be: 75 }, []);
    expect(flagged.rows[0].capacity).toMatchObject({ remaining: 0, overCapacity: 6, flagged: true });
    expect(flagged.totals).toMatchObject({ flagged: 1, overCapacity: 6 });
  });
});

describe("capacitySprintFromConfig", () => {
  it("keeps the planning day as a working day and skips holidays", () => {
    const config = {
      sprintStartDate: "2026-12-13",
      sprintEndDate: "",
      sprintWorkingDays: 10,
      planningSunday: "2026-12-13",
      weekendDays: [5, 6],
      extraHolidays: ["2026-12-15"],
      hoursPerDay: 8,
    } as unknown as Config;
    const result = capacitySprintFromConfig(config);
    expect(result.planningDay).toBe("2026-12-13");
    expect(result.workingDays).toHaveLength(9);
    expect(result.workingDays).not.toContain("2026-12-15");
    expect(result.hoursPerDay).toBe(8);
    expect(result.noTaskDays).toEqual(["2026-12-13"]);
  });

  it("keeps one planning day in a sprint longer than two weeks (the later 14-day cycle day is a working day)", () => {
    const config = {
      sprintStartDate: "2026-12-13",
      sprintEndDate: "",
      sprintWorkingDays: 20,
      planningSunday: "2026-12-13",
      weekendDays: [5, 6],
      extraHolidays: [],
      hoursPerDay: 8,
    } as unknown as Config;
    const result = capacitySprintFromConfig(config);
    expect(result.planningDay).toBe("2026-12-13");
    expect(result.noTaskDays).toEqual(["2026-12-13"]);
    expect(result.workingDays).toContain("2026-12-27");
  });
});

describe("storyHoursByPerson", () => {
  const people = [
    person({ accountId: "be", name: "Avery" }),
    person({ accountId: "fe", name: "Blake", accessTitle: "Frontend", level: "senior" }),
    person({ accountId: "em", name: "Casey", accessTitle: "Engineering Manager", level: "engineeringManager" }),
    person({ accountId: "new", name: "Drew", level: null }),
    person({ accountId: "pm", name: "Emery", accessTitle: "Product Manager", level: "senior" }),
    person({ accountId: "lend", name: "Finley", borrowed: true, accessTitle: "Frontend", level: "staff" }),
  ];
  const result = storyHoursByPerson(sprint, people, activities);

  it("gives each leveled person the hours per day minus that day's reserved hours, without the planning day", () => {
    // Junior BE: 1-1 (1 h) and monitor (2 h) spread over the 9 days after planning.
    expect(Object.keys(result.Avery)).toEqual(sprint.workingDays.slice(1));
    expect(result.Avery["2026-12-14"]).toBeCloseTo(8 - 3 / 9, 2);
    expect(result.Blake["2026-12-14"]).toBeCloseTo(8 - 1 / 9, 2);
  });

  it("counts per-team-member hours from the home people and includes borrowed people", () => {
    // EM: 1 h per team member; Avery and Blake are the leveled home members.
    expect(result.Casey["2026-12-14"]).toBeCloseTo(8 - 2 / 9, 2);
    expect(result.Finley["2026-12-14"]).toBeCloseTo(8 - 1 / 9, 2);
  });

  it("leaves people without a level and left-out titles on full days", () => {
    expect(result.Drew).toBeUndefined();
    expect(result.Emery).toBeUndefined();
  });

  it("takes lent hours off a home person and gives a borrowed person only the hours this squad was given", () => {
    const shared = storyHoursByPerson(
      sprint,
      [
        person({ accountId: "be", name: "Avery", lentHours: 34 }),
        person({
          accountId: "lend",
          name: "Finley",
          borrowed: true,
          accessTitle: "Frontend",
          level: "staff",
          joinedHours: 20,
          homeVacations: [{ startDate: "2026-12-14", endDate: "2026-12-14" }],
        }),
      ],
      activities,
    );
    const sum = (days: Record<string, number>, skip: string[] = []) =>
      Object.entries(days).reduce((total, [day, hours]) => total + (skip.includes(day) ? 0 : hours), 0);
    // Avery: 9 days × 8 h − 3 h reserved = 69 h free, minus 34 h lent = 35 h.
    expect(sum(shared.Avery)).toBeCloseTo(35, 1);
    // Finley: 20 h here, over the days they work (their home day off is skipped by the board).
    expect(sum(shared.Finley, ["2026-12-14"])).toBeCloseTo(20, 1);
  });
});

describe("planning days and whole-sprint days off", () => {
  const shortPlanning: ReservedActivity[] = activities.map((activity) =>
    activity.id === "planning" ? { ...activity, hours: { ...activity.hours, junior: all(3) } } : activity,
  );

  it("does not count what meetings leave on the planning day as free for tasks", () => {
    const result = buildSquadCapacity(sprint, [person({ accountId: "be", name: "Avery" })], shortPlanning, {}, []);
    const [avery] = result.rows;
    // Planning 3 h + 1-1 1 h + monitor 2 h = 6 h reserved; the planning day's other 5 h have no story work.
    expect(avery.capacity).toMatchObject({ reserved: 6, noTask: 5, remaining: 69 });
    expect(avery.days[0]).toMatchObject({ noTask: true, free: 0, meetings: 3 });
    expect(avery.days.reduce((total, day) => total + day.free, 0)).toBeCloseTo(69, 1);
    expect(result.totals.noTask).toBe(5);
  });

  it("does not flag someone off the whole sprint", () => {
    const result = buildSquadCapacity(
      sprint,
      [person({ accountId: "be", name: "Avery", vacations: [{ id: "v", startDate: "2026-12-13", endDate: "2026-12-24" }] })],
      activities,
      {},
      [],
    );
    expect(result.rows[0].capacity).toMatchObject({ vacation: 80, reserved: 0, noTask: 0, remaining: 0, flagged: false });
    expect(result.totals.flagged).toBe(0);
  });

  it("counts no meetings in a sprint with no working days", () => {
    const empty = { ...sprint, workingDays: [], planningDay: "" };
    const result = buildSquadCapacity(empty, [person({ accountId: "be", name: "Avery" })], activities, {}, []);
    expect(result.rows[0].capacity).toMatchObject({ available: 0, reserved: 0, overCapacity: 0 });
  });
});

describe("daysOffAfterSprint", () => {
  const weekday = (day: string) => ![5, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());

  it("lists working days off after the sprint, each once, and leaves out earlier days, weekends and holidays", () => {
    const ranges = [
      { startDate: "2026-12-01", endDate: "2026-12-03" },
      { startDate: "2026-12-24", endDate: "2026-12-29" },
      { startDate: "2026-12-28", endDate: "2026-12-28" },
    ];
    const holiday = (day: string) => weekday(day) && day !== "2026-12-29";
    expect(daysOffAfterSprint(sprint, ranges, holiday)).toEqual(["2026-12-27", "2026-12-28"]);
  });

  it("is empty for a sprint without working days", () => {
    expect(daysOffAfterSprint({ ...sprint, workingDays: [] }, [{ startDate: "2026-12-27", endDate: "2026-12-27" }], weekday)).toEqual([]);
  });
});

describe("1-1 days", () => {
  const personDay = activities.map((activity) => (activity.id === "one-to-one" ? { ...activity, when: "personDay" as const } : activity));
  const people = [
    person({ accountId: "be", name: "Avery", oneToOneDay: 2 }),
    person({ accountId: "fe", name: "Blake", accessTitle: "Frontend", level: "senior" }),
    person({ accountId: "em", name: "Casey", accessTitle: "Engineering Manager", level: "engineeringManager" }),
  ];
  /** The person's 1-1 hours on that day (undefined: none). */
  const oneToOneOn = (name: string, date: string) =>
    buildSquadCapacity(sprint, people, personDay, {}, [])
      .rows.find((row) => row.name === name)
      ?.days.find((item) => item.date === date)
      ?.activities.find((item) => item.name === "1-1")?.hours;

  it("puts each member's 1-1 on their day (default: the end of the first week) and the EM's on every member's day", () => {
    expect(oneToOneOn("Avery", "2026-12-14")).toBe(1);
    expect(oneToOneOn("Avery", "2026-12-17")).toBeUndefined();
    expect(oneToOneOn("Blake", "2026-12-17")).toBe(1);
    expect(oneToOneOn("Casey", "2026-12-14")).toBe(1);
    expect(oneToOneOn("Casey", "2026-12-17")).toBe(1);
    expect(oneToOneOn("Casey", "2026-12-15")).toBeUndefined();
    const avery = buildSquadCapacity(sprint, people, personDay, {}, []).rows.find((row) => row.name === "Avery");
    expect(avery?.oneToOneDay).toBe(2);
  });

  it("takes the 1-1 off that day's story hours on the board", () => {
    const hours = storyHoursByPerson(sprint, people, personDay);
    // Avery also has 2 h of Monitor spread over the 9 days after planning.
    expect(hours.Avery["2026-12-14"]).toBeCloseTo(8 - 1 - 2 / 9, 2);
    expect(hours.Blake["2026-12-17"]).toBe(7);
    expect(hours.Casey["2026-12-14"]).toBe(7);
  });
});
