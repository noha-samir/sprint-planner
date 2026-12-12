import { totalWorkingHoursForSprint } from "@/lib/scheduler/calendar";
import type { Config, Resource } from "@/lib/scheduler/types";

/**
 * Everyone on the board gets the new sprint's full capacity (owner decision): hours per day ×
 * working days, after the planning day and holidays. Applied when an EM starts a new sprint.
 */
export const withFullSprintCapacity = (resources: Resource[], config: Config): Resource[] => {
  const hours = totalWorkingHoursForSprint(config);
  return resources.map((resource) => ({ ...resource, capacityHours: hours, ourSquadHours: hours }));
};
