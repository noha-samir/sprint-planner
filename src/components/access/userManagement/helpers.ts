/** Access Control page types and helpers: registry payload shapes, empty drafts, squad ids, first-sprint config and labels. */
import type { AccessPersonDraft } from "@/components/access/AccessPersonModal";
import type { SprintDefaults } from "@/components/access/SquadSetupModals";
import type { AccessRegistry, Squad, UserAccount } from "@/lib/access/registry";
import type { SharedSprintSettings } from "@/lib/scheduler/sharedSprintSettings";

/** A person row as the Access API returns it, with their Jira name and home squad. */
export type AccessUserRow = UserAccount & { jiraName?: string | null; homeSquadId?: string | null };
/** The Access registry as the page loads and saves it. */
export type UserManagementPayload = Omit<AccessRegistry, "users"> & {
  users: AccessUserRow[];
  /** Registry version from GET; sent back on PUT so a concurrent change gives 409. */
  registryVersion?: string;
};
/** The status line shown above the panels. */
export type StatusMessage = { tone: "success" | "error" | "info"; text: string };

/** Registry shown before the first load. */
export const emptyRegistry: UserManagementPayload = { squads: [], users: [], squadAccounts: [] };

/** A blank Add person draft homed on the given squad. */
export const emptyDraft = (homeSquadId: string): AccessPersonDraft => ({
  email: "",
  jiraDisplayName: "",
  title: "",
  homeSquadId,
  followSquadIds: [],
  noHome: false,
  superAdmin: false,
  plannerAccess: true,
});

/** The lowest free squad-N id. */
export const nextSquadId = (squads: Squad[]): string => {
  const used = new Set(
    squads.flatMap((item) => {
      const match = /^squad-(\d+)$/.exec(item.id.trim().toLowerCase());
      return match ? [Number(match[1])] : [];
    }),
  );
  let candidate = 1;
  while (used.has(candidate)) candidate += 1;
  return `squad-${candidate}`;
};

/** A new squad's first sprint: its start date plus the shared sprint settings. */
export const firstSprintConfig = (defaults: SprintDefaults, shared: SharedSprintSettings) => ({
  sprintStartDate: defaults.sprintStartDate,
  planningSunday: defaults.sprintStartDate,
  extraHolidays: [...shared.holidays],
  hoursPerDay: shared.hoursPerDay,
  sprintWorkingDays: shared.sprintWorkingDays,
  sprintEndDate: null,
  theme: "ocean",
  releaseStrategy: shared.defaultReleaseStrategy,
  workdayStartHour: shared.workdayStartHour,
  replanAsOf: null,
});

/** The error text from a failed response body, or the fallback. */
export const readError = async (response: Response, fallback: string): Promise<string> => {
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  return body?.error ?? fallback;
};

/** A person's display label: Jira display name, Jira name, then email. */
export const personLabel = (user: AccessUserRow) => user.jiraDisplayName?.trim() || user.jiraName?.trim() || user.email;
