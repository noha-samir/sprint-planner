import { describe, expect, it } from "vitest";
import {
  normalizeHolidayDates,
  SPRINT_SETTINGS_DEFAULTS,
  sharedSprintSettingsErrors,
  withSharedSprintSettings,
} from "./sharedSprintSettings";
import type { Config } from "./types";

const config: Config = {
  sprintStartDate: "2026-12-06",
  planningSunday: "2026-12-06",
  extraHolidays: ["2026-12-01"],
  hoursPerDay: 6,
  sprintWorkingDays: 10,
  sprintEndDate: null,
  theme: "ocean",
  workdayStartHour: 11,
  releaseStrategy: "latestReleaseOnly",
};

describe("shared sprint settings", () => {
  it("defaults to 8 hours a day from 10:00 over a 10-day sprint", () => {
    expect(SPRINT_SETTINGS_DEFAULTS).toMatchObject({ hoursPerDay: 8, workdayStartHour: 10, sprintWorkingDays: 10 });
  });

  it("applies shared hours, start hour, length and holidays but keeps the squad's dates and release ordering", () => {
    const next = withSharedSprintSettings(config, { ...SPRINT_SETTINGS_DEFAULTS, sprintWorkingDays: 12, holidays: ["2026-12-25"] });
    expect(next).toMatchObject({
      sprintStartDate: "2026-12-06",
      hoursPerDay: 8,
      workdayStartHour: 10,
      sprintWorkingDays: 12,
      extraHolidays: ["2026-12-25"],
      releaseStrategy: "latestReleaseOnly",
    });
  });

  it("keeps a custom-end sprint's length", () => {
    const next = withSharedSprintSettings({ ...config, sprintEndDate: "2026-12-30", sprintWorkingDays: 7 }, SPRINT_SETTINGS_DEFAULTS);
    expect(next.sprintWorkingDays).toBe(7);
  });

  it("sorts and de-duplicates holidays and rejects bad values", () => {
    expect(normalizeHolidayDates(["2026-12-25", " 2026-01-07", "2026-12-25", "nope"])).toEqual(["2026-01-07", "2026-12-25"]);
    expect(sharedSprintSettingsErrors({ ...SPRINT_SETTINGS_DEFAULTS, hoursPerDay: 0, workdayStartHour: 24 })).toHaveLength(2); // hours, start
    expect(sharedSprintSettingsErrors(SPRINT_SETTINGS_DEFAULTS)).toEqual([]);
  });
});
