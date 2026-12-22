/** Delivery report view constants and helpers: period presets, sort and filter keys, hour text, custom range checks and ticket links. */
import { buildJiraIssueBrowseUrl, parseJiraIssueKey, type DeliveryPreset } from "@/lib/tracker/shared";
import { safeStoryHref } from "@/lib/ui/safeStoryHref";

/** Period presets with their button labels and hover hints. */
export const PRESETS: Array<{ id: DeliveryPreset; label: string; hint: string }> = [
  { id: "last-month", label: "Last Month", hint: "From one month ago through today." },
  { id: "last-3-months", label: "Last 3 Months", hint: "From three months ago through today." },
  { id: "last-6-months", label: "Last 6 Months", hint: "From six months ago through today." },
  { id: "last-year", label: "Last Year", hint: "From one year ago through today." },
  { id: "custom", label: "Custom", hint: "Pick a start and an end. The span can be at most one year." },
];

/** Issue keys sent in one details request. */
export const DETAIL_BATCH = 40;

/** A sortable column of the delivery table. */
export type SortKey = "name" | "epic" | "type" | "status" | "rollout" | "hours" | "actual" | "sprints" | "schedule" | "release";

/** A summary card that filters the delivery table. */
export type SummaryFilter = "total" | "worked" | "released" | "in-progress" | "blocked" | "cancelled";

/** Hours as text: blank while pending, - when empty. */
export const hoursText = (value: number | null, pending: boolean): string =>
  pending ? "" : value == null ? "-" : value.toLocaleString(undefined, { maximumFractionDigits: 2 });

/** Why a custom range cannot be used (missing, reversed, or over a year), or null when it is fine. */
export const customSpanError = (from: string, to: string): string | null => {
  if (!from || !to) return "Choose a start date and an end date.";
  if (from > to) return "The start date has to be on or before the end date.";
  const days = Math.round((Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / 86_400_000);
  if (days > 366) return "A custom range can be at most 1 year.";
  return null;
};

/** Steps shown in the loading dialog. */
export const LOAD_STEPS = ["Read tickets", "Load flags and dates"] as const;

/** Safe Jira browse link for a ticket key, or empty when there is no site or key. */
export const ticketHref = (siteUrl: string | undefined, key: string): string => {
  const issueKey = parseJiraIssueKey(key);
  if (!issueKey || !siteUrl?.trim()) return "";
  return safeStoryHref(buildJiraIssueBrowseUrl(siteUrl, issueKey));
};
