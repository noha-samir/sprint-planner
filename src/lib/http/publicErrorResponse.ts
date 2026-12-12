import { NextResponse } from "next/server";
import { logger } from "@/lib/logging/logger";
import { PublicError } from "./publicError";

/**
 * The message to show the user: the error's own text only when it is a PublicError.
 * Any other error is logged (so its detail is not lost) and replaced by `fallback`.
 */
export const publicErrorMessage = (error: unknown, fallback: string): string => {
  if (error instanceof PublicError) return error.message;
  logger.error("api_error_hidden", {
    fallback,
    reason: error instanceof Error ? error.message : "unknown",
  });
  return fallback;
};

/**
 * JSON error response for a failed route. PublicError keeps its message and status;
 * any other error is logged under `event` and answered with `fallback` and `status`.
 */
export const publicErrorResponse = (
  error: unknown,
  fallback: string,
  options: { event: string; status?: number; context?: Record<string, unknown> },
): NextResponse => {
  if (error instanceof PublicError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  logger.error(options.event, {
    ...options.context,
    reason: error instanceof Error ? error.message : "unknown",
  });
  return NextResponse.json({ error: fallback }, { status: options.status ?? 500 });
};
