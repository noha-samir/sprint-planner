/**
 * Parsing helpers and defaults for the board payload a client sends (config, plannerMeta, JSON columns).
 */
import { SPRINT_SETTINGS_DEFAULTS } from "@/lib/scheduler/sharedSprintSettings";
import { Prisma, type Theme, type ReleaseStrategy } from "@prisma/client";

export const asJson = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;

export const defaultConfig = () => ({
  sprintStartDate: new Date().toISOString().slice(0, 10),
  planningSunday: new Date().toISOString().slice(0, 10),
  extraHolidays: [] as string[],
  hoursPerDay: SPRINT_SETTINGS_DEFAULTS.hoursPerDay,
  sprintWorkingDays: 10,
  sprintEndDate: null as string | null,
  theme: "ocean" as const,
  releaseStrategy: SPRINT_SETTINGS_DEFAULTS.defaultReleaseStrategy,
  workdayStartHour: SPRINT_SETTINGS_DEFAULTS.workdayStartHour as number | null,
  replanAsOf: null as string | null,
});

export const asStringArray = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

export const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

export const toTheme = (value: unknown): Theme => {
  if (value === "sunset" || value === "forest" || value === "ocean") return value;
  return "ocean";
};

export const toReleaseStrategy = (value: unknown): ReleaseStrategy => {
  if (value === "latestReleaseOnly" || value === "earliestStoriesFirst") return value;
  return "earliestStoriesFirst";
};
