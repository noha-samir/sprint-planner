import { describe, expect, it } from "vitest";
import {
  allowedSquadIdsFromEntitlements,
  canReadSquad,
  canWriteSquad,
  sanitizeSquadKey,
} from "./permissions";
import type { ResolvedEntitlements } from "./types";

describe("sanitizeSquadKey", () => {
  it("treats an empty or placeholder id as no squad (no built-in default squad)", () => {
    expect(sanitizeSquadKey("Default")).toBeNull();
    expect(sanitizeSquadKey("  ")).toBeNull();
    expect(sanitizeSquadKey("Beta")).toBe("beta");
  });

  it("rejects unsafe ids", () => {
    expect(sanitizeSquadKey("../etc")).toBeNull();
    expect(sanitizeSquadKey("a".repeat(80))).toBeNull();
  });
});

describe("canReadSquad / canWriteSquad", () => {
  const ent: ResolvedEntitlements = {
    globalAdmin: false,
    memberships: [
      { squadId: "south", role: "em" },
      { squadId: "north", role: "reviewer" },
    ],
  };
  const allowed = allowedSquadIdsFromEntitlements(ent);
  const roles = Object.fromEntries(ent.memberships.map((m) => [sanitizeSquadKey(m.squadId)!, m.role]));

  it("global admin can read and write", () => {
    expect(canReadSquad({ globalAdmin: true, allowedSquads: [], squadId: "south" })).toBe(true);
    expect(canWriteSquad({ globalAdmin: true, squadRoles: {}, squadId: "south" })).toBe(true);
  });

  it("member can read allowed squads only", () => {
    expect(canReadSquad({ globalAdmin: false, allowedSquads: allowed, squadId: "south" })).toBe(true);
    expect(canReadSquad({ globalAdmin: false, allowedSquads: allowed, squadId: "other" })).toBe(false);
  });

  it("EM and editor can write for a squad", () => {
    expect(canWriteSquad({ globalAdmin: false, squadRoles: roles, squadId: "south" })).toBe(true);
    expect(canWriteSquad({ globalAdmin: false, squadRoles: roles, squadId: "north" })).toBe(false);
    expect(
      canWriteSquad({
        globalAdmin: false,
        squadRoles: { north: "editor" },
        squadId: "north",
      }),
    ).toBe(true);
  });
});
