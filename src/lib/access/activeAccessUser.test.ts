import { describe, expect, it } from "vitest";
import { isActiveAccessUser, isAssignableAccessUser } from "./activeAccessUser";

describe("isActiveAccessUser", () => {
  it("hides soft-deleted people from pickers", () => {
    expect(isActiveAccessUser({})).toBe(true);
    expect(isActiveAccessUser({ deletedAt: null })).toBe(true);
    expect(isActiveAccessUser({ deletedAt: "2026-12-09T00:00:00.000Z" })).toBe(false);
    expect(isAssignableAccessUser({ deletedAt: new Date() })).toBe(false);
  });
});
