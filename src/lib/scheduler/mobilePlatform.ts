import type { Task } from "./types";

export type MobileHoursTask = Pick<Task, "androidHours" | "iosHours" | "needsIos">;

/** iOS estimate used by schedule / Jira when the Needs iOS flag is on. */
export const effectiveIosHours = (task: MobileHoursTask): number =>
  task.needsIos ? Math.max(0, task.iosHours ?? 0) : 0;

/** Parent / weight mobile hours: Android + optional iOS. */
export const effectiveMobileHours = (task: MobileHoursTask): number =>
  Math.max(0, task.androidHours ?? 0) + effectiveIosHours(task);

