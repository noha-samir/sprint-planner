/**
 * Board settings every squad shares (super admin edits them): the mobile apps a story can target and the
 * story statuses (names matching the Jira workflow, each following a built-in status's rules).
 * Browser-safe: no server imports. The server store is `boardSettingsStore.ts`.
 */
import {
  BUILT_IN_STORY_STATUSES,
  defaultStoryStatusCatalog,
  FIXED_STORY_STATUSES,
  type StoryStatusDefinition,
} from "@/lib/scheduler/taskStatus";

export type { StoryStatusDefinition } from "@/lib/scheduler/taskStatus";

/** A mobile app a story can target. The id is stored on stories and never changes; the name is shown. */
export type MobileApp = {
  /** Stored on stories (`Task.mobileApp`); lowercase letters, digits and dashes. */
  id: string;
  /** Shown in the board and in Jira sub-task titles ("[Android] [<name> app] …"). */
  name: string;
  /** Hidden apps are not offered for new picks; stories that already have one keep it. */
  hidden: boolean;
};

/** The shared board settings. */
export type BoardSettings = {
  mobileApps: MobileApp[];
  storyStatuses: StoryStatusDefinition[];
};

/** A status row as the settings form sends it: `previousName` is the saved name it was renamed from. */
export type StoryStatusEdit = StoryStatusDefinition & { previousName?: string | null };

/** No apps are built in: a super admin adds them in board settings (see `mobileAppsFromFlags` for unsaved boards). */
export const DEFAULT_MOBILE_APPS: MobileApp[] = [];

/** Defaults when nothing is saved yet. */
export const BOARD_SETTINGS_DEFAULTS: BoardSettings = {
  mobileApps: DEFAULT_MOBILE_APPS,
  storyStatuses: defaultStoryStatusCatalog(),
};

/** Value of `Task.mobileApp` for a story without an app. */
export const NO_MOBILE_APP = "none";

const APP_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const MAX_APPS = 20;
const MAX_NAME = 40;

const appSuffix = / app$/i;

/** A stored app id for a new app name: lowercase, dashes, unique among `taken`. */
export const mobileAppIdFromName = (name: string, taken: readonly string[]): string => {
  const base =
    name
      .trim()
      .toLowerCase()
      .replace(appSuffix, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 36) || "app";
  const used = new Set([...taken, NO_MOBILE_APP]);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
};

/**
 * Stored app id from a saved value: a known id shape, or "none". Unknown ids are kept (an app may be hidden),
 * so a story never loses its app because of a settings change.
 */
export const normalizeMobileAppFlag = (value: unknown): string => {
  const raw = typeof value === "string" ? value.trim().toLowerCase().replace(appSuffix, "") : "";
  return APP_ID.test(raw) && raw !== NO_MOBILE_APP ? raw : NO_MOBILE_APP;
};

const comparable = (value: string) => value.trim().toLowerCase().replace(appSuffix, "").replace(/s$/, "");

/**
 * The app a typed cell names (its id or name, with or without " app", singular or plural), or null.
 * Hidden apps match too, so pasted rows keep their app.
 */
export const findMobileAppByText = (text: string, apps: readonly MobileApp[]): MobileApp | null => {
  const wanted = comparable(text);
  if (!wanted) return null;
  return apps.find((app) => comparable(app.id) === wanted || comparable(app.name) === wanted) ?? null;
};

/** Short name of the story's app (e.g. "Field"), or null when it has none. Unknown ids show as the id. */
export const mobileAppName = (flag: string | undefined, apps: readonly MobileApp[]): string | null => {
  if (!flag || flag === NO_MOBILE_APP) return null;
  return apps.find((app) => app.id === flag)?.name ?? flag;
};

/** Label of the story's app (e.g. "Field app"), or null when it has none. */
export const mobileAppLabel = (flag: string | undefined, apps: readonly MobileApp[]): string | null => {
  const name = mobileAppName(flag, apps);
  if (!name) return null;
  return appSuffix.test(name) ? name : `${name} app`;
};

/** Apps offered in a picker: the visible ones, plus the story's current app when it is hidden. */
export const pickableMobileApps = (apps: readonly MobileApp[], current?: string): MobileApp[] =>
  apps.filter((app) => !app.hidden || app.id === current);

/**
 * The app list for a board that never saved one: one visible app per app flag stories already use,
 * named from its id ("field-app" → "Field app"), so existing stories keep their app.
 */
export const mobileAppsFromFlags = (flags: readonly string[]): MobileApp[] => {
  const ids = [...new Set(flags.map((flag) => flag.trim()).filter((flag) => flag && flag !== NO_MOBILE_APP))].sort();
  return ids.map((id) => {
    const words = id.replace(/[-_]+/g, " ").trim();
    return { id, name: words.charAt(0).toUpperCase() + words.slice(1), hidden: false };
  });
};

/** Cleaned list: trimmed names, booleans for hidden. Does not validate. */
export const normalizeMobileApps = (value: unknown): MobileApp[] => {
  if (!Array.isArray(value)) return DEFAULT_MOBILE_APPS;
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || typeof row.name !== "string") return [];
    return [{ id: row.id.trim(), name: row.name.trim(), hidden: row.hidden === true }];
  });
};

/**
 * Problems with a submitted list; empty when it can be saved.
 * @param apps - The new list.
 * @param savedIds - Ids already saved: they may be hidden but never removed (stories may use them).
 */
export const mobileAppsErrors = (apps: readonly MobileApp[], savedIds: readonly string[]): string[] => {
  const errors: string[] = [];
  if (apps.length > MAX_APPS) errors.push(`Add at most ${MAX_APPS} mobile apps.`);
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const app of apps) {
    if (!APP_ID.test(app.id) || app.id === NO_MOBILE_APP) errors.push(`"${app.id}" is not a valid app id.`);
    if (!app.name || app.name.length > MAX_NAME) errors.push(`App names must be 1 to ${MAX_NAME} characters.`);
    if (ids.has(app.id)) errors.push(`The app id "${app.id}" is used twice.`);
    if (names.has(app.name.toLowerCase())) errors.push(`The app name "${app.name}" is used twice.`);
    ids.add(app.id);
    names.add(app.name.toLowerCase());
  }
  const removed = savedIds.filter((id) => !ids.has(id));
  if (removed.length > 0) errors.push(`Apps cannot be removed, only hidden (${removed.join(", ")}).`);
  return [...new Set(errors)];
};

const MAX_STATUSES = 40;
const MAX_STATUS_NAME = 60;
const lower = (value: string) => value.trim().toLowerCase();

/** Cleaned status list from a stored value; the defaults when it is not a list. Does not validate. */
export const normalizeStoryStatuses = (value: unknown): StoryStatusDefinition[] => {
  if (!Array.isArray(value)) return defaultStoryStatusCatalog();
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (typeof row.name !== "string" || typeof row.behavesLike !== "string") return [];
    const builtIn = BUILT_IN_STORY_STATUSES.find((status) => lower(status) === lower(row.behavesLike as string));
    return [
      {
        name: row.name.trim(),
        behavesLike: builtIn ?? row.behavesLike.trim(),
        hiddenByDefault: row.hiddenByDefault === true,
        excludedFromSchedule: row.excludedFromSchedule === true,
      },
    ];
  });
};

/**
 * Problems with a submitted status list; empty when it can be saved.
 * Discoped and To Do keep their names (new stories start in To Do; Discoped never goes to Jira).
 */
export const storyStatusesErrors = (statuses: readonly StoryStatusDefinition[]): string[] => {
  const errors: string[] = [];
  if (statuses.length === 0 || statuses.length > MAX_STATUSES) errors.push(`Keep from 1 to ${MAX_STATUSES} statuses.`);
  const names = new Set<string>();
  for (const status of statuses) {
    const name = status.name.trim();
    if (!name || name.length > MAX_STATUS_NAME) errors.push(`Status names must be 1 to ${MAX_STATUS_NAME} characters.`);
    if (names.has(lower(name))) errors.push(`The status "${name}" is listed twice.`);
    names.add(lower(name));
    if (!BUILT_IN_STORY_STATUSES.some((builtIn) => lower(builtIn) === lower(status.behavesLike))) {
      errors.push(`"${name}" must behave like one of the planner's statuses.`);
    }
  }
  for (const fixed of FIXED_STORY_STATUSES) {
    const row = statuses.find((status) => lower(status.name) === lower(fixed));
    if (!row || row.name !== fixed || lower(row.behavesLike) !== lower(fixed)) {
      errors.push(`Keep the "${fixed}" status with its name and meaning.`);
    }
  }
  return [...new Set(errors)];
};

/**
 * Renames in a submitted list: saved name → new name, for rows whose `previousName` is a saved status.
 * @param edits - The submitted rows.
 * @param savedNames - Names saved before this change.
 */
export const storyStatusRenames = (
  edits: readonly StoryStatusEdit[],
  savedNames: readonly string[],
): Array<{ from: string; to: string }> =>
  edits.flatMap((edit) => {
    const from = edit.previousName?.trim();
    if (!from || from === edit.name.trim()) return [];
    const saved = savedNames.find((name) => lower(name) === lower(from));
    return saved ? [{ from: saved, to: edit.name.trim() }] : [];
  });

/** Saved names that a submitted list neither keeps nor renames. */
export const removedStoryStatuses = (edits: readonly StoryStatusEdit[], savedNames: readonly string[]): string[] => {
  const kept = new Set(edits.flatMap((edit) => [lower(edit.name), ...(edit.previousName ? [lower(edit.previousName)] : [])]));
  return savedNames.filter((name) => !kept.has(lower(name)));
};
