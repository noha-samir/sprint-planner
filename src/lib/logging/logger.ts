/**
 * Structured JSON logger for the server. Every field goes through the redaction rules in redact.ts
 * (emails masked, secrets and tokens removed, long text cut), so call sites cannot leak them.
 */
import "server-only";
import { redactField, redactText } from "./redact";

type LogLevel = "info" | "warn" | "error";

type LogFields = Record<string, unknown>;

const write = (level: LogLevel, message: string, fields?: LogFields) => {
  const safeFields = Object.fromEntries(
    Object.entries(fields ?? {}).map(([key, value]) => [key, redactField(key, value)]),
  );
  const payload = {
    level,
    message: redactText(message),
    time: new Date().toISOString(),
    ...safeFields,
  };
  const line = JSON.stringify(payload);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.info(line);
  }
};

export const logger = {
  info: (message: string, fields?: LogFields) => write("info", message, fields),
  warn: (message: string, fields?: LogFields) => write("warn", message, fields),
  error: (message: string, fields?: LogFields) => write("error", message, fields),
};

/**
 * Log an error that the caller handles with a fallback value (so the failure is not lost).
 * @param event - Log event name.
 * @param error - The caught value.
 */
export const logHandledError = (event: string, error: unknown) =>
  logger.warn(event, { reason: error instanceof Error ? error.message : "unknown" });
