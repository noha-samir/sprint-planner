/**
 * Options, limits and the stale-version error of a board save.
 */
import { Prisma } from "@prisma/client";

export class StalePlannerWriteError extends Error {
  serverUpdatedAt: string | null;

  constructor(serverUpdatedAt: string | null) {
    super("Planner state was updated elsewhere. Reload and retry.");
    this.name = "StalePlannerWriteError";
    this.serverUpdatedAt = serverUpdatedAt;
  }
}

export type WriteSquadPlannerOptions = {
  /** Client's last known server updatedAt. Required when server already has state. */
  baseUpdatedAt?: string | null;
  /** Max tasks accepted in one write (DoS guard). */
  maxTasks?: number;
  maxResources?: number;
  /**
   * Who is saving, when not a super admin. "editor": refuse sprint dates and settings, holidays,
   * Mark Progress and buffer hours (the EM's). "em": refuse hours per day, workday start and holidays
   * unless a new sprint takes the shared settings (the super admin's).
   */
  guardSprintLifecycle?: "editor" | "em";
  /**
   * Extra writes that must commit with this save or not at all (e.g. the archive of the sprint
   * being closed). Runs inside the save's transaction after the version check and the sprint guard.
   */
  inTransaction?: (tx: Prisma.TransactionClient) => Promise<void>;
  /**
   * Starting a new sprint: the sprint takes the shared weekend days and release times. On other saves they keep
   * the sprint's copy (only the super admin changes them, from the sprint settings). A first save copies them too.
   */
  newSprint?: boolean;
};

export const DEFAULT_MAX_TASKS = 500;

export const DEFAULT_MAX_RESOURCES = 200;
