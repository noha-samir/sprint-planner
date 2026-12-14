import type { NextResponse } from "next/server";
import { apiError } from "./apiError";
import { PublicError } from "./publicError";

/** Response for a body that could not be read: 413 when too large, otherwise 400. */
export const unreadableBodyResponse = (error: unknown): NextResponse =>
  error instanceof PublicError ? apiError(error.status, error.message) : apiError(400, "Invalid JSON body.");

/**
 * For `readJsonBody(...).catch(...)`: use `fallback` for a missing or malformed body,
 * but keep the 413 for one that is too large (the thrown PublicError).
 */
export const unlessTooLarge =
  <T>(fallback: T) =>
  (error: unknown): T => {
    if (error instanceof PublicError) throw error;
    return fallback;
  };

/** Most API bodies are small forms. */
export const DEFAULT_JSON_BODY_LIMIT = 256 * 1024;
/** Whole-board saves, sprint archives and Delivery exports (Vercel's own cap is 4.5 MB). */
export const LARGE_JSON_BODY_LIMIT = 4 * 1024 * 1024;

const tooLarge = (maxBytes: number) =>
  new PublicError(`Request is too large (limit ${Math.round(maxBytes / 1024)} KB).`, 413);

/**
 * Read and parse a JSON request body, refusing anything over `maxBytes`
 * (checked on the declared length and again while reading).
 * Throws PublicError(413) when too large, SyntaxError when not JSON.
 */
export const readJsonBody = async (
  request: Request,
  maxBytes: number = DEFAULT_JSON_BODY_LIMIT,
): Promise<unknown> => {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw tooLarge(maxBytes);
  }
  if (!request.body) {
    return JSON.parse("");
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel();
      throw tooLarge(maxBytes);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(bytes));
};
