import { resourceTypeFromPersonTitle, type PersonTitle } from "@/lib/access/personTitle";
import { capacityHoursAfterVacation, expandDateRange, type VacationSpan } from "@/lib/planner/personCapacity";
import { matchPlannerPerson, matchResourceByAssigneeLabel } from "@/lib/planner/resourceIdentity";
import type { SquadPersonRecord } from "@/lib/planner/squadPeopleClient";
import { devCapacityFromAssignedHours } from "@/lib/scheduler/capacityBreakdown";
import type { Config, Resource, ResourceType } from "@/lib/scheduler/types";

/** People title implied by a board capacity row, for people whose profile has no title yet. */
export const TITLE_BY_RESOURCE_TYPE: Partial<Record<ResourceType, PersonTitle>> = {
  BE: "Backend",
  FE: "Frontend",
  MO: "Mobile",
  QC: "Quality Control",
  PM: "Product Manager",
};

/** Who a person card is opened for: a person key (My People) or an assignee label (dashboard). */
export type PersonCardTarget = {
  accountId?: string | null;
  label?: string | null;
};

/**
 * Find the person profile and their capacity row on the open board.
 * The profile is matched by Jira account id; a dashboard label goes through the board row's account id,
 * then the profile name. The board row is matched by account id first, then by the profile name.
 * @param target - Account id and/or the label that was clicked.
 * @param people - Profiles loaded for the open squad.
 * @param resources - Capacity rows on the open board.
 * @returns The profile and board row; either may be null.
 */
export const resolvePersonCard = (
  target: PersonCardTarget,
  people: SquadPersonRecord[],
  resources: Resource[],
): { person: SquadPersonRecord | null; resource: Resource | null } => {
  const accountId = target.accountId?.trim() || null;
  const label = target.label?.trim() || null;
  const byAccount = (id: string | null | undefined) => {
    const key = id?.trim();
    return key ? people.find((person) => person.accountId === key) ?? null : null;
  };

  let resource: Resource | null = accountId
    ? resources.find((row) => row.jiraAccountId?.trim() === accountId) ?? null
    : null;
  if (!resource && !accountId && label) {
    resource = matchResourceByAssigneeLabel(label, resources);
  }

  let person = byAccount(accountId) ?? byAccount(resource?.jiraAccountId);
  if (!person && label) {
    const candidates = people.filter((row) => !row.headerOnly);
    const matched = matchPlannerPerson(
      label,
      candidates.map((row) => ({ name: row.name })),
    );
    person = matched ? candidates.find((row) => row.name === matched.name) ?? null : null;
  }
  if (!person && resource) {
    const name = resource.name.trim().toLowerCase();
    person = people.find((row) => !row.headerOnly && row.name.trim().toLowerCase() === name) ?? null;
  }

  if (!resource && person) {
    const name = person.name.trim().toLowerCase();
    resource =
      resources.find((row) => row.jiraAccountId?.trim() === person.accountId) ??
      resources.find((row) => row.name.trim().toLowerCase() === name) ??
      null;
  }
  return { person, resource };
};

/**
 * Capacity row to read utilization and stories with. A profile with no board row gets a stand-in
 * built from its name and title, so the card still lists the stories assigned to that name.
 * @param person - Profile, when known.
 * @param resource - Board row, when there is one.
 * @returns The row to use, or null when neither is known.
 */
export const personCardResource = (
  person: SquadPersonRecord | null,
  resource: Resource | null,
): Resource | null => {
  if (resource) return resource;
  if (!person) return null;
  return {
    name: person.name,
    type: person.accessTitle ? resourceTypeFromPersonTitle(person.accessTitle) : "OtherSquad",
    jiraAccountId: person.accountId,
  };
};

export type PersonCapacitySummary = {
  /** Sprint hours after this person's days off. */
  homeCapacity: number;
  /** Hours taken here plus hours lent to other squads. */
  loadHours: number;
  hoursLeft: number;
  devCapacityHours: number;
  overloadHours: number;
  utilizationPct: number;
};

/**
 * Home-squad capacity for a person, as shown on My People and on the person card.
 * @param input - Squad calendar, days off, hours lent to other squads, and hours taken on this board.
 * @returns Capacity, load, hours left, dev capacity, overload, and utilization percent.
 */
export const personCapacitySummary = (input: {
  config: Config;
  vacations: VacationSpan[];
  lentHours: number;
  takenHours: number;
  /** Shared development hours per day; defaults to 6. */
  devHoursPerDay?: number;
}): PersonCapacitySummary => {
  const vacationDates = input.vacations.flatMap((row) => expandDateRange(row.startDate, row.endDate));
  const homeCapacity = capacityHoursAfterVacation(input.config, vacationDates);
  const loadHours = input.takenHours + input.lentHours;
  const devCapacityHours = devCapacityFromAssignedHours(homeCapacity, input.config.hoursPerDay, input.devHoursPerDay);
  return {
    homeCapacity,
    loadHours,
    hoursLeft: Math.max(0, homeCapacity - loadHours),
    devCapacityHours,
    overloadHours: Math.max(0, loadHours - homeCapacity),
    utilizationPct:
      devCapacityHours > 0 ? Math.min(999, Math.round((input.takenHours / devCapacityHours) * 100)) : 0,
  };
};
