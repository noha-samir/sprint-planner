/** Capacity numbers checked against the default activity list that the migration seeds. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { normalizeReservedActivities, reservedActivitiesErrors } from "./activities";
import {
  personCapacity,
  reservedHours,
  reservedHoursPerDay,
  reservedHoursPerLevel,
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

  it("cleans unknown values and reports problems", () => {
    const [activity] = normalizeReservedActivities([
      { id: " x ", name: " Talk ", group: "odd", when: "never", hours: { junior: { hours: 1, per: "?" }, staff: 5 } },
    ]);
    expect(activity).toMatchObject({ id: "x", name: "Talk", group: "team", when: "spread", appliesTo: "all" });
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
