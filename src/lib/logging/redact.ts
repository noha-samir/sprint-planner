/**
 * Log redaction rules, applied to every field the logger writes.
 * - Emails keep their first letter and domain: `a***@example.com`.
 * - Fields named like secrets (token, password, secret, apiKey, authorization) are replaced.
 * - Basic/Bearer credentials and long token-like strings inside text are replaced.
 * - Long text is cut to `MAX_LOG_TEXT` characters.
 */

const EMAIL = /([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;
const AUTH_HEADER = /\b(Basic|Bearer)\s+[A-Za-z0-9+/=._-]{8,}/gi;
const TOKEN_LIKE = /\b[A-Za-z0-9_\-+/=]{40,}\b/g;
const SECRET_KEY = /(token|password|secret|apikey|api_key|authorization|cookie)/i;

/** Longest text value written to a log line. */
export const MAX_LOG_TEXT = 500;

/**
 * Redact one text value.
 * @param text - Raw text (an error message, an email, ...).
 */
export const redactText = (text: string): string => {
  const masked = text
    .replace(AUTH_HEADER, "$1 [redacted]")
    .replace(TOKEN_LIKE, "[redacted]")
    .replace(EMAIL, "$1***@$2");
  return masked.length > MAX_LOG_TEXT ? `${masked.slice(0, MAX_LOG_TEXT)}…` : masked;
};

/**
 * Redact one log field.
 * @param key - Field name.
 * @param value - Field value.
 */
export const redactField = (key: string, value: unknown): unknown => {
  if (value === null || value === undefined) return value;
  if (SECRET_KEY.test(key)) return "[redacted]";
  if (typeof value === "string") return redactText(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  return redactText(JSON.stringify(value) ?? "");
};
