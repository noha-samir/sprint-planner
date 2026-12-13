/**
 * The one error format for every API route:
 *
 *   { "error": "<message safe to show>", "code": "<ApiErrorCode>", ...extra }
 *
 * `error` stays a plain string so existing clients keep working; `code` is a fixed value
 * clients can branch on. `toErrorResponse` turns any thrown value into this shape and never
 * returns internal details (they are logged on the server instead).
 */
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { logger } from "@/lib/logging/logger";
import { PublicError } from "./publicError";

export type ApiErrorCode =
  | "BAD_REQUEST"
  | "VALIDATION"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "STALE_WRITE"
  | "PAYLOAD_TOO_LARGE"
  | "RATE_LIMITED"
  | "UPSTREAM"
  | "UNAVAILABLE"
  | "INTERNAL";

/** Default code for an HTTP status, used when a route does not name one. */
export const codeForStatus = (status: number): ApiErrorCode => {
  switch (status) {
    case 400:
      return "BAD_REQUEST";
    case 401:
      return "UNAUTHENTICATED";
    case 403:
      return "FORBIDDEN";
    case 404:
      return "NOT_FOUND";
    case 409:
      return "CONFLICT";
    case 413:
      return "PAYLOAD_TOO_LARGE";
    case 422:
      return "VALIDATION";
    case 429:
      return "RATE_LIMITED";
    case 502:
    case 504:
      return "UPSTREAM";
    case 503:
      return "UNAVAILABLE";
    default:
      return status >= 500 ? "INTERNAL" : "BAD_REQUEST";
  }
};

/**
 * Build an error response in the standard shape.
 * @param status - HTTP status.
 * @param message - Text safe to show the user.
 * @param extra - Optional extra fields (for example `serverUpdatedAt`), and `code` to override the default.
 */
export const apiError = (
  status: number,
  message: string,
  extra?: Record<string, unknown> & { code?: ApiErrorCode },
  init?: { headers?: HeadersInit },
): NextResponse =>
  NextResponse.json({ error: message, code: codeForStatus(status), ...extra }, { status, headers: init?.headers });

/**
 * 400 VALIDATION response listing only the names of the fields that failed (never the schema or values).
 * @param error - The Zod error.
 * @param message - Text safe to show the user.
 */
export const validationError = (error: ZodError, message = "Some fields are missing or invalid."): NextResponse => {
  const fields = [...new Set(error.issues.map((issue) => issue.path.join(".")).filter(Boolean))];
  return apiError(400, message, { code: "VALIDATION", fields });
};

/** Prisma error codes that mean the database was unreachable or busy (worth retrying). */
const DATABASE_BUSY_CODES = new Set(["P1001", "P1002", "P1008", "P1017", "P2024"]);

const prismaCode = (error: unknown): string =>
  typeof error === "object" && error !== null && "code" in error ? String((error as { code: unknown }).code) : "";

/**
 * Turn any thrown value into a standard error response.
 * - PublicError (and subclasses such as JiraApiError): its own message and status.
 * - ZodError: 400 VALIDATION with the names of the fields that failed (no schema dump).
 * - SyntaxError from JSON.parse: 400 BAD_REQUEST.
 * - Prisma "record not found": 404. Database unreachable or busy: 503.
 * - Anything else: logged under `event`, answered with `fallback` and 500.
 * @param error - The caught value.
 * @param fallback - Message shown when the error is not safe to show.
 * @param event - Log event name.
 * @param context - Extra log fields (for example the squad id). Never shown to the user.
 */
export const toErrorResponse = (
  error: unknown,
  fallback: string,
  event: string,
  context?: Record<string, unknown>,
): NextResponse => {
  if (error instanceof PublicError) {
    return apiError(error.status, error.message);
  }
  if (error instanceof ZodError) {
    return validationError(error);
  }
  if (error instanceof SyntaxError) {
    return apiError(400, "Invalid JSON body.");
  }
  const code = prismaCode(error);
  if (code === "P2025") {
    return apiError(404, "Not found.");
  }
  if (DATABASE_BUSY_CODES.has(code)) {
    logger.error(event, { ...context, reason: "database_unavailable", code });
    return apiError(503, "The database is busy. Try again in a moment.");
  }
  logger.error(event, { ...context, reason: error instanceof Error ? error.message : "unknown" });
  return apiError(500, fallback);
};

/**
 * Add the standard `code` field to an error response a route built by hand
 * (`NextResponse.json({ error }, { status })`). Success responses and non-JSON bodies are returned as is.
 */
const withErrorCode = async (response: Response): Promise<Response> => {
  if (response.ok || !(response.headers.get("content-type") ?? "").includes("application/json")) {
    return response;
  }
  const body = (await response.clone().json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.error !== "string" || typeof body.code === "string") return response;
  return NextResponse.json(
    { ...body, code: codeForStatus(response.status) },
    { status: response.status, headers: response.headers },
  );
};

/**
 * Wrap a route handler so it always answers in the standard error format:
 * a thrown error becomes a safe JSON response (never Next.js's HTML 500), and
 * error responses built by the handler get their `code`.
 * @param event - Log event name for unexpected failures, e.g. "api.history.post".
 * @param fallback - Message shown for unexpected failures.
 * @param handler - The route handler.
 */
export const withRoute =
  <A extends unknown[]>(event: string, fallback: string, handler: (...args: A) => Promise<Response>) =>
  async (...args: A): Promise<Response> => {
    try {
      return await withErrorCode(await handler(...args));
    } catch (error) {
      return toErrorResponse(error, fallback, event);
    }
  };
