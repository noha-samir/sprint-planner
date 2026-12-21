/**
 * Reserved activities: the shared list (super admin) of meetings and recurring work that comes out of each
 * person's sprint hours before story work. Stored as JSON in `CapacitySettings.reservedActivities`.
 */

/** Capacity levels, in display order. Same values as the `CapacityLevel` database enum. */
export const CAPACITY_LEVELS = ["junior", "senior", "staff", "engineeringManager", "seniorEngineeringManager"] as const;
export type CapacityLevel = (typeof CAPACITY_LEVELS)[number];

export const CAPACITY_LEVEL_LABELS: Record<CapacityLevel, string> = {
  junior: "Junior",
  senior: "Senior",
  staff: "Staff",
  engineeringManager: "Engineering manager",
  seniorEngineeringManager: "Senior engineering manager",
};

/** Manager levels: their hours come from reserved activities only (Jira estimates are not counted for them). */
export const MANAGER_LEVELS: readonly CapacityLevel[] = ["engineeringManager", "seniorEngineeringManager"];

/** True for the engineering manager and senior engineering manager levels. */
export const isManagerLevel = (level: CapacityLevel | null | undefined): boolean =>
  Boolean(level && MANAGER_LEVELS.includes(level));

/** Tracks an activity can be limited to. A person's track comes from their title. */
export const ACTIVITY_TRACKS = ["all", "be", "fe", "mobile", "qa"] as const;
export type ActivityTrack = (typeof ACTIVITY_TRACKS)[number];

/** A person's track (every track but "all"), in display order. */
export const PERSON_TRACKS = ["be", "fe", "mobile", "qa"] as const;
export type PersonTrack = (typeof PERSON_TRACKS)[number];

export const ACTIVITY_TRACK_LABELS: Record<ActivityTrack, string> = {
  all: "All",
  be: "BE",
  fe: "FE",
  mobile: "Mobile",
  qa: "QA",
};

export const ACTIVITY_GROUPS = ["ceremony", "team", "em"] as const;
export type ActivityGroup = (typeof ACTIVITY_GROUPS)[number];

export const ACTIVITY_GROUP_LABELS: Record<ActivityGroup, string> = {
  ceremony: "Sprint ceremony",
  team: "Team activity",
  em: "EM activity",
};

/**
 * Which sprint days an activity's hours fall on (used to plan each day), in display order: last day, planning day,
 * one chosen day, each person's 1-1 day, then the ones spread over the sprint.
 */
export const ACTIVITY_WHEN = ["lastDay", "planningDay", "oneDay", "personDay", "dailyExceptPlanning", "spread"] as const;
export type ActivityWhen = (typeof ACTIVITY_WHEN)[number];

export const ACTIVITY_WHEN_LABELS: Record<ActivityWhen, string> = {
  lastDay: "Last working day",
  planningDay: "Planning day",
  oneDay: "One day of the sprint",
  personDay: "Each person's 1-1 day",
  dailyExceptPlanning: "Every working day except planning day",
  spread: "Spread over the other days",
};

/** Short group titles for lists ordered by when. */
export const ACTIVITY_WHEN_GROUP_TITLES: Record<ActivityWhen, string> = {
  lastDay: "On the last day",
  planningDay: "On the planning day",
  oneDay: "On one day",
  personDay: "On the 1-1 day",
  dailyExceptPlanning: "Every day",
  spread: "Spread over the sprint",
};

/** Highest day number a one-day activity can take. */
export const ACTIVITY_MAX_DAY = 60;

/**
 * The list ordered by when the activities happen (last day, planning day, one day, 1-1 day, daily, spread); the saved
 * order is kept inside each group.
 */
export const sortActivitiesByWhen = <T extends { when: ActivityWhen }>(activities: readonly T[]): T[] =>
  activities
    .map((activity, index) => ({ activity, index }))
    .sort((a, b) => ACTIVITY_WHEN.indexOf(a.activity.when) - ACTIVITY_WHEN.indexOf(b.activity.when) || a.index - b.index)
    .map((row) => row.activity);

/** How a level's hours are counted: once per sprint, per working day (not the planning day), or per team member. */
export const ACTIVITY_PER = ["sprint", "workingDay", "teamMember"] as const;
export type ActivityPer = (typeof ACTIVITY_PER)[number];

export const ACTIVITY_PER_LABELS: Record<ActivityPer, string> = {
  sprint: "per sprint",
  workingDay: "per working day",
  teamMember: "per team member",
};

/** Hours one level spends on an activity. */
export type LevelHours = { hours: number; per: ActivityPer };

export type ReservedActivity = {
  id: string;
  name: string;
  group: ActivityGroup;
  /** Tracks that take part, in display order; empty = everyone (people without a track too). */
  tracks: PersonTrack[];
  when: ActivityWhen;
  /** One-day activities: the working day of the sprint it falls on (1 = first working day). */
  day?: number;
  notes: string;
  /** Null for a level = that level does not take part. */
  hours: Record<CapacityLevel, LevelHours | null>;
};

const oneOf = <T extends string>(values: readonly T[], value: unknown, fallback: T): T =>
  typeof value === "string" && (values as readonly string[]).includes(value) ? (value as T) : fallback;

/**
 * An activity's tracks from stored or submitted JSON: the `tracks` list, or (lists saved before several tracks)
 * the single `appliesTo` track. All four tracks, "all" or nothing mean everyone (empty list).
 */
export const normalizeActivityTracks = (tracks: unknown, legacyAppliesTo?: unknown): PersonTrack[] => {
  const picked = Array.isArray(tracks)
    ? tracks
    : typeof legacyAppliesTo === "string" && legacyAppliesTo !== "all"
      ? [legacyAppliesTo]
      : [];
  const known = PERSON_TRACKS.filter((track) => picked.includes(track));
  return known.length === PERSON_TRACKS.length ? [] : known;
};

/** "All" or the tracks joined ("BE + Mobile"). */
export const activityTracksLabel = (tracks: readonly PersonTrack[]): string =>
  tracks.length === 0 ? ACTIVITY_TRACK_LABELS.all : tracks.map((track) => ACTIVITY_TRACK_LABELS[track]).join(" + ");

const levelHours = (value: unknown): LevelHours | null => {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const hours = typeof row.hours === "number" && Number.isFinite(row.hours) ? row.hours : null;
  if (hours === null) return null;
  return { hours, per: oneOf(ACTIVITY_PER, row.per, "sprint") };
};

/**
 * Cleaned activity list from stored or submitted JSON: unknown keys dropped, unknown values set to safe defaults.
 * Does not validate; see `reservedActivitiesErrors`.
 * @param value - The stored JSON (null when nothing is saved).
 */
export const normalizeReservedActivities = (value: unknown): ReservedActivity[] => {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || typeof row.name !== "string") return [];
    const hours = (row.hours && typeof row.hours === "object" ? row.hours : {}) as Record<string, unknown>;
    const when = oneOf(ACTIVITY_WHEN, row.when, "spread");
    const day =
      typeof row.day === "number" && Number.isFinite(row.day)
        ? Math.min(ACTIVITY_MAX_DAY, Math.max(1, Math.round(row.day)))
        : 1;
    return [
      {
        id: row.id.trim(),
        name: row.name.trim(),
        group: oneOf(ACTIVITY_GROUPS, row.group, "team"),
        tracks: normalizeActivityTracks(row.tracks, row.appliesTo),
        when,
        ...(when === "oneDay" ? { day } : {}),
        notes: typeof row.notes === "string" ? row.notes.trim() : "",
        hours: Object.fromEntries(
          CAPACITY_LEVELS.map((level) => [
            level,
            // Lists saved before the senior EM level existed: senior EMs start with the EM hours.
            level === "seniorEngineeringManager" && !("seniorEngineeringManager" in hours)
              ? levelHours(hours.engineeringManager)
              : levelHours(hours[level]),
          ]),
        ) as Record<CapacityLevel, LevelHours | null>,
      },
    ];
  });
};

/**
 * Problems with a submitted list; empty when it can be saved.
 * @param activities - The cleaned list.
 */
export const reservedActivitiesErrors = (activities: readonly ReservedActivity[]): string[] => {
  const errors: string[] = [];
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const activity of activities) {
    if (!activity.id) errors.push("Every activity needs an id.");
    if (!activity.name) errors.push("Every activity needs a name.");
    if (activity.name.length > 80) errors.push(`"${activity.name.slice(0, 20)}…" is longer than 80 characters.`);
    if (activity.notes.length > 300) errors.push(`Notes for ${activity.name} are longer than 300 characters.`);
    const id = activity.id.toLowerCase();
    const name = activity.name.toLowerCase();
    if (id && ids.has(id)) errors.push(`The id ${activity.id} is used twice.`);
    if (name && names.has(name)) errors.push(`${activity.name} is listed twice.`);
    ids.add(id);
    names.add(name);
    for (const level of CAPACITY_LEVELS) {
      const value = activity.hours[level];
      if (value && (value.hours < 0 || value.hours > 200)) {
        errors.push(`${activity.name}: ${CAPACITY_LEVEL_LABELS[level]} hours must be between 0 and 200.`);
      }
    }
  }
  if (activities.length > 100) errors.push("At most 100 activities.");
  return errors;
};

/**
 * Id for a new activity: the name in lower case with "-" between words, plus "-2", "-3"… when taken.
 * @param name - The activity name.
 * @param takenIds - Ids already in the list.
 */
export const activityIdFromName = (name: string, takenIds: readonly string[]): string => {
  const taken = new Set(takenIds.map((id) => id.toLowerCase()));
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "activity";
  if (!taken.has(base)) return base;
  let number = 2;
  while (taken.has(`${base}-${number}`)) number += 1;
  return `${base}-${number}`;
};
