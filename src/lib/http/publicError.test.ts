import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/logging/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { PublicError } from "./publicError";
import { publicErrorMessage, publicErrorResponse } from "./publicErrorResponse";

describe("publicError", () => {
  it("shows a PublicError's own message and status", async () => {
    const response = publicErrorResponse(new PublicError("Pick a squad.", 409), "Failed", { event: "x" });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "Pick a squad.", code: "CONFLICT" });
  });

  it("hides any other error's text behind the fallback", async () => {
    const leak = new Error("Invalid `prisma.user.update()` invocation: connection to db.internal failed");
    const response = publicErrorResponse(leak, "Could not save.", { event: "x", status: 503 });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Could not save.", code: "UNAVAILABLE" });
    expect(publicErrorMessage(leak, "Could not save.")).toBe("Could not save.");
  });
});
