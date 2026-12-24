/**
 * J-1: Jira hours fields that a status change may need, shared by every squad (the super admin sets them on
 * Sprint settings). Jira refuses to move an issue into some statuses while a required hours field is empty; Push
 * checks these rules first and asks for the empty values. A story's actual and review hours are the sum of its
 * sub-tasks. J-2: the Delivery report reads the same actual and review fields, and expects review to take a share
 * (`reviewEstimatePercent`) of the development estimate, since Jira has no review estimate field. Each field's Jira id
 * is set per squad (Squad → Jira fields); `fieldIds` keeps the older shared ids, used only for a squad without its own.
 * Browser-safe: no server imports.
 */

/** The hours fields, in the order they are shown. Their Jira ids are each squad's own (Squad → Jira fields). */
export const JIRA_HOURS_FIELDS = [
  { key: "developmentEstimate", label: "Development Estimate in Hours", summed: false },
  { key: "testingEstimate", label: "Testing Estimate in Hours", summed: false },
  { key: "developmentActual", label: "Development Actual in Hours", summed: true },
  { key: "testingActual", label: "Testing Actual in Hours", summed: true },
  { key: "reviewTime", label: "Review Time in Hours", summed: true },
] as const;

export type JiraHoursFieldKey = (typeof JIRA_HOURS_FIELDS)[number]["key"];

/** Fields that had a shared Jira id before the ids moved to each squad (kept as a fallback). */
export const JIRA_HOURS_OWN_FIELD_KEYS = ["developmentActual", "testingActual", "reviewTime"] as const;
export type JiraHoursOwnFieldKey = (typeof JIRA_HOURS_OWN_FIELD_KEYS)[number];

/** The shared rules. */
export type JiraHoursRules = {
  /**
   * Older shared Jira ids (e.g. customfield_10050) of the actual and review hours fields; "" = not set. Used only for a
   * squad that has not set its own under Squad → Jira fields. No longer edited in the app.
   */
  fieldIds: Record<JiraHoursOwnFieldKey, string>;
  /** Status names (as on the board) that need each field before Jira moves an issue there. */
  neededFor: Record<JiraHoursFieldKey, string[]>;
  /** Delivery report: expected review hours as a percentage of the development estimate (0 to 100). */
  reviewEstimatePercent: number;
};

/** Review share used until the super admin changes it. */
export const DEFAULT_REVIEW_ESTIMATE_PERCENT = 10;

const MAX_STATUSES_PER_FIELD = 40;
const MAX_STATUS_LENGTH = 60;
const FIELD_ID_PATTERN = /^customfield_\d{1,10}$/;

/** Nothing set: Push behaves as before. */
export const EMPTY_JIRA_HOURS_RULES: JiraHoursRules = {
  fieldIds: { developmentActual: "", testingActual: "", reviewTime: "" },
  neededFor: { developmentEstimate: [], testingEstimate: [], developmentActual: [], testingActual: [], reviewTime: [] },
  reviewEstimatePercent: DEFAULT_REVIEW_ESTIMATE_PERCENT,
};

/** Label of one field. */
export const jiraHoursFieldLabel = (key: JiraHoursFieldKey): string =>
  JIRA_HOURS_FIELDS.find((field) => field.key === key)?.label ?? key;

/** True for the fields a story takes as the sum of its sub-tasks. */
export const isSummedJiraHoursField = (key: JiraHoursFieldKey): boolean =>
  JIRA_HOURS_FIELDS.some((field) => field.key === key && field.summed);

const statusList = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const names: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const name = item.trim().slice(0, MAX_STATUS_LENGTH);
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    names.push(name);
    if (names.length >= MAX_STATUSES_PER_FIELD) break;
  }
  return names;
};

/**
 * Read stored or posted rules; anything missing or malformed becomes empty.
 * @param value - The `BoardSettings.jiraHoursRules` JSON or a request body.
 */
export const normalizeJiraHoursRules = (value: unknown): JiraHoursRules => {
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const ids = record.fieldIds && typeof record.fieldIds === "object" ? (record.fieldIds as Record<string, unknown>) : {};
  const needed = record.neededFor && typeof record.neededFor === "object" ? (record.neededFor as Record<string, unknown>) : {};
  return {
    fieldIds: Object.fromEntries(
      JIRA_HOURS_OWN_FIELD_KEYS.map((key) => [key, typeof ids[key] === "string" ? (ids[key] as string).trim() : ""]),
    ) as JiraHoursRules["fieldIds"],
    neededFor: Object.fromEntries(JIRA_HOURS_FIELDS.map((field) => [field.key, statusList(needed[field.key])])) as JiraHoursRules["neededFor"],
    reviewEstimatePercent:
      typeof record.reviewEstimatePercent === "number" && Number.isFinite(record.reviewEstimatePercent)
        ? Math.round(record.reviewEstimatePercent * 10) / 10
        : DEFAULT_REVIEW_ESTIMATE_PERCENT,
  };
};

/**
 * Problems that stop a save: an older shared field id that is not `customfield_<number>`, or a review percentage
 * outside 0 to 100. Field ids are each squad's own, so statuses can be picked for any field.
 */
export const jiraHoursRulesErrors = (rules: JiraHoursRules): string[] => {
  const errors: string[] = [];
  for (const key of JIRA_HOURS_OWN_FIELD_KEYS) {
    const id = rules.fieldIds[key];
    if (id && !FIELD_ID_PATTERN.test(id)) errors.push(`${jiraHoursFieldLabel(key)}: use a Jira field id like customfield_10050.`);
  }
  if (rules.reviewEstimatePercent < 0 || rules.reviewEstimatePercent > 100) {
    errors.push("Expected review time: use a percentage from 0 to 100.");
  }
  return errors;
};

/** True when at least one status needs a field (otherwise Push skips the check). */
export const hasJiraHoursRules = (rules: JiraHoursRules): boolean =>
  JIRA_HOURS_FIELDS.some((field) => rules.neededFor[field.key].length > 0);

/**
 * The fields needed to move into any of `statuses` (case-insensitive), in display order.
 * @param rules - Shared rules.
 * @param statuses - Statuses the move enters (the target and any passed on the way).
 */
export const jiraHoursFieldsNeededFor = (rules: JiraHoursRules, statuses: readonly string[]): JiraHoursFieldKey[] => {
  const entered = new Set(statuses.map((status) => status.trim().toLowerCase()).filter(Boolean));
  return JIRA_HOURS_FIELDS.filter((field) => rules.neededFor[field.key].some((status) => entered.has(status.toLowerCase()))).map(
    (field) => field.key,
  );
};

/** One empty value the Push dialog asks for. */
export type TransitionHoursAsk = {
  issueKey: string;
  /** "Story" or the sub-task's summary. */
  issueLabel: string;
  field: JiraHoursFieldKey;
};

/** Everything the dialog asks for one story. */
export type TransitionHoursStory = {
  taskId: string;
  parentKey: string;
  asks: TransitionHoursAsk[];
  /** Fields the story takes as the sum of its sub-tasks (shown, not asked). */
  summedOnStory: JiraHoursFieldKey[];
};

/** Values typed in the dialog: issue key → field → hours. Sent with the push. */
export type TransitionHoursValues = Record<string, Partial<Record<JiraHoursFieldKey, number>>>;

/**
 * Keep only real hours (0 to 1,000, finite) for known fields and issue keys.
 * @param value - Request body part.
 */
export const normalizeTransitionHoursValues = (value: unknown): TransitionHoursValues => {
  if (!value || typeof value !== "object") return {};
  const result: TransitionHoursValues = {};
  for (const [issueKey, fields] of Object.entries(value as Record<string, unknown>).slice(0, 200)) {
    if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(issueKey) || !fields || typeof fields !== "object") continue;
    const kept: Partial<Record<JiraHoursFieldKey, number>> = {};
    for (const field of JIRA_HOURS_FIELDS) {
      const hours = (fields as Record<string, unknown>)[field.key];
      if (typeof hours === "number" && Number.isFinite(hours) && hours >= 0 && hours <= 1000) kept[field.key] = hours;
    }
    if (Object.keys(kept).length > 0) result[issueKey] = kept;
  }
  return result;
};
