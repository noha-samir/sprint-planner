/** Weekend days, the release-warning and planning weekdays, and the production cutoff (A-2 settings). */
import { describe, expect, it } from "vitest";
import {
  firstWorkingWeekday,
  getProductionReleaseDateFrom,
  isNonWorkingDay,
  isSprintCalendarSlotDay,
  lastWorkingWeekday,
  nextPlanningDayKey,
  resolveThursdayReleaseScope,
  weekendDaysOf,
} from "./calendar";
import { sharedSprintSettingsErrors, SPRINT_SETTINGS_DEFAULTS, withSharedSprintSettings } from "./sharedSprintSettings";
import { thursdayReleaseChipLabel, type Config } from "./types";

const base: Config = {
  sprintStartDate: "2026-12-06",
  planningSunday: "2026-12-06",
  extraHolidays: [],
  hoursPerDay: 8,
  sprintWorkingDays: 10,
  theme: "ocean",
  workdayStartHour: 10,
};
const satSun: Config = { ...base, weekendDays: [0, 6] };
/** Local date (month is 1-based). */
const day = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h, 0, 0, 0);

describe("weekend days", () => {
  it("defaults to Friday and Saturday when unset, empty or the whole week", () => {
    expect(weekendDaysOf(base)).toEqual([5, 6]);
    expect(weekendDaysOf({ weekendDays: [] })).toEqual([5, 6]);
    expect(weekendDaysOf({ weekendDays: [0, 1, 2, 3, 4, 5, 6] })).toEqual([5, 6]);
  });

  it("derives Thursday warning and Sunday planning for a Friday–Saturday weekend", () => {
    expect(lastWorkingWeekday(base)).toBe(4);
    expect(firstWorkingWeekday(base)).toBe(0);
  });

  it("derives Friday warning and Monday planning for a Saturday–Sunday weekend", () => {
    expect(lastWorkingWeekday(satSun)).toBe(5);
    expect(firstWorkingWeekday(satSun)).toBe(1);
  });

  it("uses the configured weekend for working days and calendar columns", () => {
    const friday = day(2026, 12, 11);
    const sunday = day(2026, 12, 13);
    expect(isNonWorkingDay(friday, base)).toBe(true);
    expect(isNonWorkingDay(friday, satSun)).toBe(false);
    expect(isSprintCalendarSlotDay(sunday, satSun)).toBe(false);
    expect(isSprintCalendarSlotDay(friday, satSun)).toBe(true);
  });

  it("suggests the next planning day on or after a date", () => {
    expect(nextPlanningDayKey(day(2026, 12, 9), base)).toBe("2026-12-13");
    expect(nextPlanningDayKey(day(2026, 12, 13), base)).toBe("2026-12-13");
    expect(nextPlanningDayKey(day(2026, 12, 9), satSun)).toBe("2026-12-14");
  });

  it("flags releases on the last working day before the weekend", () => {
    const thursday = day(2026, 12, 10);
    const friday = day(2026, 12, 11);
    expect(resolveThursdayReleaseScope(thursday, friday, base)).toBe("uat");
    expect(resolveThursdayReleaseScope(thursday, friday, satSun)).toBe("production");
    expect(thursdayReleaseChipLabel("production", "Friday")).toBe("Friday · Production");
    expect(thursdayReleaseChipLabel("uat")).toBe("Thursday · UAT");
  });
});

describe("production release times", () => {
  it("keeps 16:00 and 10:00 by default", () => {
    const uat = day(2026, 12, 7, 17);
    const prod = getProductionReleaseDateFrom(uat, base);
    expect(prod.getDate()).toBe(9);
    expect(prod.getHours()).toBe(10);
  });

  it("uses the configured cutoff and next-day hour", () => {
    const config = { ...base, releaseCutoffHour: 18, nextDayReleaseHour: 11 };
    expect(getProductionReleaseDateFrom(day(2026, 12, 7, 17), config).getHours()).toBe(17);
    const late = getProductionReleaseDateFrom(day(2026, 12, 7, 19), config);
    expect([late.getDate(), late.getHours()]).toEqual([9, 11]);
  });
});

describe("shared settings", () => {
  it("copies the weekend and release times into a sprint config", () => {
    const shared = { ...SPRINT_SETTINGS_DEFAULTS, weekendDays: [0, 6], releaseCutoffHour: 15, nextDayReleaseHour: 9 };
    const next = withSharedSprintSettings(base, shared);
    expect(next).toMatchObject({ weekendDays: [0, 6], releaseCutoffHour: 15, nextDayReleaseHour: 9 });
  });

  it.each([
    ["no weekend day", { weekendDays: [] }],
    ["six weekend days", { weekendDays: [0, 1, 2, 3, 4, 5] }],
    ["a repeated day", { weekendDays: [5, 5] }],
    ["a cutoff of 24", { releaseCutoffHour: 24 }],
    ["a next-day hour below 0", { nextDayReleaseHour: -1 }],
  ])("refuses %s", (_label, patch) => {
    expect(sharedSprintSettingsErrors({ ...SPRINT_SETTINGS_DEFAULTS, ...patch }).length).toBeGreaterThan(0);
  });

  it("accepts the defaults", () => {
    expect(sharedSprintSettingsErrors(SPRINT_SETTINGS_DEFAULTS)).toEqual([]);
  });
});
