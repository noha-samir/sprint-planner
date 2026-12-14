import "server-only";

import { prisma } from "@/lib/db/prisma";
import { PublicError } from "@/lib/http/publicError";
import { totalWorkingHoursForSprint } from "@/lib/scheduler/calendar";
import {
  normalizeHolidayDates,
  normalizeWeekendDays,
  SPRINT_SETTINGS_DEFAULTS,
  sharedSprintSettingsErrors,
  type SharedSprintSettings,
  type SprintSettingsApplyMode,
} from "@/lib/scheduler/sharedSprintSettings";

const SETTINGS_ID = 1;

/** The shared sprint settings and holiday calendar (defaults when nothing is saved yet). */
export const readSharedSprintSettings = async (): Promise<SharedSprintSettings> => {
  const [row, holidays] = await Promise.all([
    prisma.sprintSettings.findUnique({ where: { id: SETTINGS_ID } }),
    prisma.publicHoliday.findMany({ select: { date: true }, orderBy: { date: "asc" } }),
  ]);
  return {
    hoursPerDay: row?.hoursPerDay ?? SPRINT_SETTINGS_DEFAULTS.hoursPerDay,
    devHoursPerDay: row?.devHoursPerDay ?? SPRINT_SETTINGS_DEFAULTS.devHoursPerDay,
    workdayStartHour: row?.workdayStartHour ?? SPRINT_SETTINGS_DEFAULTS.workdayStartHour,
    sprintWorkingDays: row?.sprintWorkingDays ?? SPRINT_SETTINGS_DEFAULTS.sprintWorkingDays,
    defaultReleaseStrategy: row?.defaultReleaseStrategy ?? SPRINT_SETTINGS_DEFAULTS.defaultReleaseStrategy,
    holidays: holidays.map((holiday) => holiday.date),
    weekendDays: row?.weekendDays?.length ? row.weekendDays : SPRINT_SETTINGS_DEFAULTS.weekendDays,
    releaseCutoffHour: row?.releaseCutoffHour ?? SPRINT_SETTINGS_DEFAULTS.releaseCutoffHour,
    nextDayReleaseHour: row?.nextDayReleaseHour ?? SPRINT_SETTINGS_DEFAULTS.nextDayReleaseHour,
  };
};

/**
 * Save the shared settings (super admin). With "now", every squad's current sprint takes the
 * new hours, workday start, weekend, release times, normal length (unless it has a custom end date) and holidays at once;
 * with "next_sprint", squads keep their current values until their EM starts the next sprint.
 * Each squad keeps its own release ordering either way.
 * @returns the number of squads whose current sprint changed.
 */
export const writeSharedSprintSettings = async (
  input: SharedSprintSettings,
  apply: SprintSettingsApplyMode,
): Promise<{ settings: SharedSprintSettings; squadsUpdated: number }> => {
  const settings: SharedSprintSettings = { ...input, holidays: normalizeHolidayDates(input.holidays) };
  const errors = sharedSprintSettingsErrors(settings);
  settings.weekendDays = normalizeWeekendDays(settings.weekendDays);
  if (errors.length > 0) {
    throw new PublicError(errors.join(" "), 400);
  }

  const squadsUpdated = await prisma.$transaction(async (tx) => {
    const values = {
      hoursPerDay: settings.hoursPerDay,
      devHoursPerDay: settings.devHoursPerDay,
      workdayStartHour: settings.workdayStartHour,
      sprintWorkingDays: settings.sprintWorkingDays,
      defaultReleaseStrategy: settings.defaultReleaseStrategy,
      weekendDays: settings.weekendDays,
      releaseCutoffHour: settings.releaseCutoffHour,
      nextDayReleaseHour: settings.nextDayReleaseHour,
    };
    await tx.sprintSettings.upsert({
      where: { id: SETTINGS_ID },
      create: { id: SETTINGS_ID, ...values },
      update: values,
    });
    await tx.publicHoliday.deleteMany({ where: { date: { notIn: settings.holidays } } });
    if (settings.holidays.length > 0) {
      await tx.publicHoliday.createMany({
        data: settings.holidays.map((date) => ({ date })),
        skipDuplicates: true,
      });
    }

    if (apply !== "now") return 0;
    const squads = await tx.sprintConfig.findMany({ select: { squadId: true } });
    const squadIds = squads.map((row) => row.squadId);
    if (squadIds.length === 0) return 0;
    await tx.sprintConfig.updateMany({
      where: { squadId: { in: squadIds } },
      data: {
        hoursPerDay: settings.hoursPerDay,
        workdayStartHour: settings.workdayStartHour,
        weekendDays: settings.weekendDays,
        releaseCutoffHour: settings.releaseCutoffHour,
        nextDayReleaseHour: settings.nextDayReleaseHour,
      },
    });
    await tx.sprintConfig.updateMany({
      where: { squadId: { in: squadIds }, sprintEndDate: null },
      data: { sprintWorkingDays: settings.sprintWorkingDays },
    });
    await tx.squadHoliday.deleteMany({ where: { squadId: { in: squadIds } } });
    if (settings.holidays.length > 0) {
      await tx.squadHoliday.createMany({
        data: squadIds.flatMap((squadId) => settings.holidays.map((date) => ({ squadId, date }))),
      });
    }
    return squadIds.length;
  });

  return { settings, squadsUpdated };
};

/**
 * Full sprint capacity (total hours) for one person on a squad's current sprint:
 * hours per day × working days, after the planning day and holidays. Development time is
 * the shared development-hours share of this (see capacityBreakdown). Uses the shared settings when the squad
 * has no sprint yet.
 */
export const squadSprintCapacityHours = async (squadId: string): Promise<number> => {
  const [config, holidays] = await Promise.all([
    prisma.sprintConfig.findUnique({ where: { squadId } }),
    prisma.squadHoliday.findMany({ where: { squadId }, select: { date: true } }),
  ]);
  if (config) {
    return totalWorkingHoursForSprint({
      sprintStartDate: config.sprintStartDate,
      planningSunday: config.planningSunday,
      sprintEndDate: config.sprintEndDate,
      hoursPerDay: config.hoursPerDay,
      sprintWorkingDays: config.sprintWorkingDays,
      extraHolidays: holidays.map((row) => row.date),
      weekendDays: config.weekendDays,
      theme: "ocean",
    });
  }
  const shared = await readSharedSprintSettings();
  const today = new Date().toISOString().slice(0, 10);
  return totalWorkingHoursForSprint({
    sprintStartDate: today,
    planningSunday: today,
    hoursPerDay: shared.hoursPerDay,
    weekendDays: shared.weekendDays,
    sprintWorkingDays: shared.sprintWorkingDays,
    extraHolidays: shared.holidays,
    theme: "ocean",
  });
};
