/**
 * Board settings every squad shares (super admin edits them): the mobile apps a story can target.
 * Browser-safe: no server imports. The server store is `boardSettingsStore.ts`.
 */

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
};

/** The apps the board started with, used until a super admin saves a list. */
export const DEFAULT_MOBILE_APPS: MobileApp[] = [
  { id: "star", name: "Star", hidden: false },
  { id: "hubs", name: "Hubs", hidden: false },
];

/** Defaults when nothing is saved yet. */
export const BOARD_SETTINGS_DEFAULTS: BoardSettings = { mobileApps: DEFAULT_MOBILE_APPS };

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

/** Short name of the story's app (e.g. "Star"), or null when it has none. Unknown ids show as the id. */
export const mobileAppName = (flag: string | undefined, apps: readonly MobileApp[]): string | null => {
  if (!flag || flag === NO_MOBILE_APP) return null;
  return apps.find((app) => app.id === flag)?.name ?? flag;
};

/** Label of the story's app (e.g. "Star app"), or null when it has none. */
export const mobileAppLabel = (flag: string | undefined, apps: readonly MobileApp[]): string | null => {
  const name = mobileAppName(flag, apps);
  if (!name) return null;
  return appSuffix.test(name) ? name : `${name} app`;
};

/** Apps offered in a picker: the visible ones, plus the story's current app when it is hidden. */
export const pickableMobileApps = (apps: readonly MobileApp[], current?: string): MobileApp[] =>
  apps.filter((app) => !app.hidden || app.id === current);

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
