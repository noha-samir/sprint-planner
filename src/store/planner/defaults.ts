/** Default sprint config and the empty story the store starts new rows from. */
import { SPRINT_SETTINGS_DEFAULTS } from "@/lib/scheduler/sharedSprintSettings";
import { todayDateKey } from "@/lib/scheduler/calendar";
import type { Config, Task } from "@/lib/scheduler/types";
import { DEFAULT_TASK_STATUS } from "@/lib/scheduler/taskStatus";

/** Sprint config for a board that has none yet: starts today with the shared defaults. */
export const createDefaultConfig = (): Config => {
  const today = todayDateKey();
  return {
    sprintStartDate: today,
    planningSunday: today,
    extraHolidays: [],
    hoursPerDay: SPRINT_SETTINGS_DEFAULTS.hoursPerDay,
    sprintWorkingDays: SPRINT_SETTINGS_DEFAULTS.sprintWorkingDays,
    sprintEndDate: null,
    theme: "ocean",
    releaseStrategy: SPRINT_SETTINGS_DEFAULTS.defaultReleaseStrategy,
    workdayStartHour: SPRINT_SETTINGS_DEFAULTS.workdayStartHour,
    replanAsOf: null,
  };
};

/** A blank story with every field at its empty value and a new id. */
export const emptyTask = (): Task => ({
  id: crypto.randomUUID(),
  storyName: "",
  storyLink: "",
  tags: [],
  taskNotes: "",
  poPriority: null,
  feDevs: [],
  feHours: 0,
  beDevs: [],
  beHours: 0,
  androidDevs: [],
  androidHours: 0,
  iosDevs: [],
  iosHours: 0,
  needsIos: false,
  mobileApp: "none",
  moStartDate: null,
  integrationHours: 0,
  integrationFlags: {
    needsDevOps: false,
    needsCdc: false,
    needsDbSync: false,
    needsOtherSquad: false,
    needsThirdParty: false,
  },
  qcs: [],
  qcHours: 0,
  productManagers: [],
  bufferHours: 0,
  replanFromStep: null,
  carryToNextSprint: false,
  carriedFromPreviousSprint: false,
  remainingFeHours: null,
  remainingBeHours: null,
  remainingAndroidHours: null,
  remainingIosHours: null,
  remainingQcHours: null,
  remainingIntegrationHours: null,
  remainingBufferHours: null,
  releaseGroup: null,
  status: DEFAULT_TASK_STATUS,
});
