import { PublicError } from "@/lib/http/publicError";

/** A Jira failure with a message already made safe for users (see publicJiraErrorMessage). */
export class JiraApiError extends PublicError {
  constructor(message: string, status: number) {
    super(message, status);
    this.name = "JiraApiError";
  }
}

/** Map upstream Jira failures to safe client-facing messages (no raw body leakage). */
export const publicJiraErrorMessage = (status: number, fallback: string): string => {
  if (status === 401 || status === 403) {
    return "Jira rejected the request. Check your API token and permissions.";
  }
  if (status === 404) {
    return "Jira issue was not found.";
  }
  if (status === 429) {
    return "Jira rate limit exceeded. Try again shortly.";
  }
  if (status >= 500) {
    return "Jira is temporarily unavailable. Try again later.";
  }
  return fallback;
};

/** Statuses where Jira's own reason is a validation message worth showing (bad or conflicting input). */
const REASON_STATUSES = new Set([400, 409, 422]);
const MAX_REASONS = 4;
const MAX_REASON_LENGTH = 200;

/**
 * Readable reasons from a Jira error body: its `errorMessages` and the messages under `errors` (one per field; a
 * plain field name is put in front, a custom field id is left out because the message usually names the field).
 * Only those strings are used, never the raw body; each is cut to 200 characters, at most 4, duplicates dropped.
 * @param bodyText - Response body text (JSON from Jira, or anything else).
 */
export const jiraErrorReasons = (bodyText: string): string[] => {
  let body: unknown;
  try {
    body = JSON.parse(bodyText);
  } catch {
    return [];
  }
  if (!body || typeof body !== "object") return [];
  const { errorMessages, errors } = body as { errorMessages?: unknown; errors?: unknown };
  const reasons: string[] = [];
  if (Array.isArray(errorMessages)) {
    for (const message of errorMessages) if (typeof message === "string") reasons.push(message);
  }
  if (errors && typeof errors === "object" && !Array.isArray(errors)) {
    for (const [field, message] of Object.entries(errors as Record<string, unknown>)) {
      if (typeof message !== "string") continue;
      const named = /^customfield_\d+$/i.test(field) || message.toLowerCase().includes(field.toLowerCase());
      reasons.push(named ? message : `${field}: ${message}`);
    }
  }
  const cleaned = reasons
    .map((reason) => reason.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .map((reason) => (reason.length > MAX_REASON_LENGTH ? `${reason.slice(0, MAX_REASON_LENGTH - 1)}…` : reason));
  return [...new Set(cleaned)].slice(0, MAX_REASONS);
};

/**
 * Safe message for a failed Jira write: for a validation failure (400, 409, 422) Jira's own reasons follow the
 * fallback ("Failed to update ABC-1 — Release type is required."); otherwise the same as publicJiraErrorMessage.
 * @param response - The failed Jira response (its body is read here).
 * @param fallback - What failed, e.g. "Failed to create Jira subtask".
 */
export const jiraWriteErrorMessage = async (response: Response, fallback: string): Promise<string> => {
  const text = await response.text().catch(() => "");
  if (!REASON_STATUSES.has(response.status)) return publicJiraErrorMessage(response.status, fallback);
  const reasons = jiraErrorReasons(text);
  return reasons.length > 0 ? `${fallback} — ${reasons.join(" · ")}` : fallback;
};
