import { NextResponse } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("@/lib/logging/logger", () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));

import { logger } from "@/lib/logging/logger";
import { apiError, codeForStatus, toErrorResponse, withRoute } from "./apiError";
import { PublicError } from "./publicError";

const bodyOf = async (response: Response) => ({ status: response.status, body: await response.json() });

describe("codeForStatus", () => {
  it("maps statuses to fixed codes", () => {
    expect(codeForStatus(401)).toBe("UNAUTHENTICATED");
    expect(codeForStatus(403)).toBe("FORBIDDEN");
    expect(codeForStatus(409)).toBe("CONFLICT");
    expect(codeForStatus(413)).toBe("PAYLOAD_TOO_LARGE");
    expect(codeForStatus(503)).toBe("UNAVAILABLE");
    expect(codeForStatus(500)).toBe("INTERNAL");
  });
});

describe("apiError", () => {
  it("keeps error as a string and adds code and extra fields", async () => {
    expect(await bodyOf(apiError(409, "Board changed.", { code: "STALE_WRITE", serverUpdatedAt: "t" }))).toEqual({
      status: 409,
      body: { error: "Board changed.", code: "STALE_WRITE", serverUpdatedAt: "t" },
    });
  });
});

describe("toErrorResponse", () => {
  it("returns a PublicError's own message and status", async () => {
    expect(await bodyOf(toErrorResponse(new PublicError("Squad is required.", 400), "x", "e"))).toEqual({
      status: 400,
      body: { error: "Squad is required.", code: "BAD_REQUEST" },
    });
  });

  it("lists failed field names for a ZodError without dumping the schema", async () => {
    const result = z.object({ email: z.string().email(), age: z.number() }).safeParse({ email: "no", age: "x" });
    const response = await bodyOf(toErrorResponse(result.error, "x", "e"));
    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: "Some fields are missing or invalid.", code: "VALIDATION", fields: ["email", "age"] });
  });

  it("maps busy-database and not-found Prisma errors", async () => {
    expect((await bodyOf(toErrorResponse({ code: "P2024" }, "x", "e"))).status).toBe(503);
    expect((await bodyOf(toErrorResponse({ code: "P2025" }, "x", "e"))).status).toBe(404);
  });

  it("hides any other error behind the fallback and logs it", async () => {
    const response = await bodyOf(toErrorResponse(new Error("connection string leaked"), "Could not save.", "api.test"));
    expect(response).toEqual({ status: 500, body: { error: "Could not save.", code: "INTERNAL" } });
    expect(logger.error).toHaveBeenCalledWith("api.test", { reason: "connection string leaked" });
  });
});

describe("withRoute", () => {
  it("turns a thrown error into a JSON error instead of crashing", async () => {
    const handler = withRoute("api.test", "Something went wrong.", async () => {
      throw new Error("boom");
    });
    expect(await bodyOf(await handler())).toEqual({ status: 500, body: { error: "Something went wrong.", code: "INTERNAL" } });
  });

  it("adds a code to error responses the handler built by hand, keeping other fields and headers", async () => {
    const handler = withRoute("api.test", "x", async () =>
      NextResponse.json({ error: "Too many.", extra: 1 }, { status: 429, headers: { "Retry-After": "5" } }),
    );
    const response = await handler();
    expect(response.headers.get("Retry-After")).toBe("5");
    expect(await bodyOf(response)).toEqual({ status: 429, body: { error: "Too many.", extra: 1, code: "RATE_LIMITED" } });
  });

  it("leaves success responses and existing codes untouched", async () => {
    const ok = withRoute("api.test", "x", async () => NextResponse.json({ ok: true }));
    expect(await bodyOf(await ok())).toEqual({ status: 200, body: { ok: true } });
    const stale = withRoute("api.test", "x", async () => apiError(409, "Changed.", { code: "STALE_WRITE" }));
    expect((await bodyOf(await stale())).body.code).toBe("STALE_WRITE");
  });
});
