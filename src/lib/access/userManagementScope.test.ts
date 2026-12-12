import { describe, expect, it } from "vitest";
import type { AccessRegistry } from "./registry";
import {
  allowedSquadIdsForUserManagement,
  emailsOnSquad,
  scopeAccessRegistry,
  userMatchesSquadFilter,
} from "./userManagementScope";

const registry = (): AccessRegistry => ({
  squads: [
    { id: "ventures", name: "Alpha", emEmail: "em@example.com", pmEmails: ["pm@example.com"] },
    { id: "ship", name: "Beta", emEmail: "lead@example.com", pmEmails: [] },
  ],
  users: [
    { email: "em@example.com", role: "em", squadId: "ventures" },
    { email: "dev@example.com", role: "editor", squadId: "ventures" },
    { email: "lead@example.com", role: "em", squadId: "ship" },
    { email: "admin@example.com", role: "super_admin", squadId: "ventures" },
    { email: "shared@example.com", role: "reviewer", squadId: "ventures" },
    { email: "pm@example.com", role: "reviewer", squadId: null, title: "Product Manager" },
  ],
  squadAccounts: [{ email: "shared@example.com", role: "reviewer", squadId: "ship" }],
});

describe("allowedSquadIdsForUserManagement", () => {
  it("returns null for super admin", () => {
    expect(
      allowedSquadIdsForUserManagement({
        globalAdmin: true,
        role: "super_admin",
        squadId: "ventures",
        allowedSquads: ["ventures", "ship"],
      }),
    ).toBeNull();
  });

  it("returns the EM allowed squads", () => {
    expect(
      allowedSquadIdsForUserManagement({
        role: "em",
        squadId: "ship",
        allowedSquads: ["ship"],
      }),
    ).toEqual(["ship"]);
  });

  it("unions primary squad with extra allowed squads for non-admins", () => {
    expect(
      allowedSquadIdsForUserManagement({
        role: "editor",
        squadId: "ventures",
        allowedSquads: ["ship"],
      })?.sort(),
    ).toEqual(["ship", "ventures"]);
  });
});

describe("scopeAccessRegistry", () => {
  it("keeps only squad lead users and extra memberships", () => {
    const scoped = scopeAccessRegistry(registry(), ["ship"]);
    expect(scoped.squads.map((squad) => squad.id)).toEqual(["ship"]);
    expect(scoped.users.map((user) => user.email).sort()).toEqual(["lead@example.com", "shared@example.com"]);
    expect(scoped.squadAccounts).toEqual([
      { email: "shared@example.com", role: "reviewer", squadId: "ship" },
    ]);
  });

  it("includes a super admin on the squad they sit on", () => {
    const scoped = scopeAccessRegistry(registry(), ["ventures"]);
    expect(scoped.users.map((user) => user.email)).toContain("admin@example.com");
  });

  it("does not scope super-admin viewers", () => {
    expect(scopeAccessRegistry(registry(), null)).toEqual(registry());
  });
});

describe("userMatchesSquadFilter", () => {
  it("passes every row when the filter is all squads", () => {
    expect(
      userMatchesSquadFilter(
        { email: "em@example.com", squadId: "ventures" },
        "all",
        { squadAccounts: [], squads: registry().squads },
      ),
    ).toBe(true);
  });

  it("matches primary squad and extra membership", () => {
    const extra = { squadAccounts: registry().squadAccounts, squads: registry().squads };
    expect(
      userMatchesSquadFilter({ email: "lead@example.com", squadId: "ship" }, "ship", extra),
    ).toBe(true);
    expect(
      userMatchesSquadFilter({ email: "em@example.com", squadId: "ventures" }, "ship", extra),
    ).toBe(false);
    expect(
      userMatchesSquadFilter({ email: "shared@example.com", squadId: "ventures" }, "ship", extra),
    ).toBe(true);
    expect(
      userMatchesSquadFilter({ email: "", squadId: null, savedEmail: null }, "ship", extra),
    ).toBe(true);
  });

  it("prefers PersonHome homeSquadId over a stale Access sit squad", () => {
    const extra = { squadAccounts: [], squads: registry().squads };
    const amira = {
      email: "amira@example.com",
      squadId: "squad-1",
      homeSquadId: "ventures",
    };
    expect(userMatchesSquadFilter(amira, "ventures", extra)).toBe(true);
    expect(userMatchesSquadFilter(amira, "squad-1", extra)).toBe(false);
  });

  it("matches an EM with null sit squad via Squad.emEmail", () => {
    const extra = { squadAccounts: [], squads: registry().squads };
    const drifted = { email: "em@example.com", role: "em" as const, squadId: null, homeSquadId: null };
    expect(userMatchesSquadFilter(drifted, "ventures", extra)).toBe(true);
    expect(userMatchesSquadFilter(drifted, "ship", extra)).toBe(false);
  });

  it("matches a PM via Squad.pmEmails", () => {
    const extra = { squadAccounts: [], squads: registry().squads };
    expect(
      userMatchesSquadFilter(
        { email: "pm@example.com", role: "reviewer", squadId: null, homeSquadId: null },
        "ventures",
        extra,
      ),
    ).toBe(true);
  });

  it("lists super admins on All, Super admins, and their home squad", () => {
    const extra = { squadAccounts: [], squads: registry().squads };
    const admin = { email: "admin@example.com", role: "super_admin" as const, squadId: "ventures" };
    expect(userMatchesSquadFilter(admin, "ship", extra)).toBe(false);
    expect(userMatchesSquadFilter(admin, "ventures", extra)).toBe(true);
    expect(userMatchesSquadFilter(admin, "all", extra)).toBe(true);
    expect(userMatchesSquadFilter(admin, "super_admins", extra)).toBe(true);
    expect(
      userMatchesSquadFilter({ email: "lead@example.com", role: "em", squadId: "ship" }, "super_admins", extra),
    ).toBe(false);
  });

  it("puts soft-deleted people only on the Removed filter", () => {
    const extra = { squadAccounts: [], squads: registry().squads };
    const removed = {
      email: "gone@example.com",
      role: "editor" as const,
      squadId: "ship",
      deletedAt: "2026-12-11T00:00:00.000Z",
    };
    expect(userMatchesSquadFilter(removed, "removed", extra)).toBe(true);
    expect(userMatchesSquadFilter(removed, "all", extra)).toBe(false);
    expect(userMatchesSquadFilter(removed, "ship", extra)).toBe(false);
    expect(userMatchesSquadFilter({ ...removed, deletedAt: null }, "all", extra)).toBe(true);
    expect(userMatchesSquadFilter({ ...removed, deletedAt: null, removed: true }, "all", extra)).toBe(false);
    expect(userMatchesSquadFilter({ ...removed, deletedAt: null, removed: true }, "removed", extra)).toBe(true);
  });

  it("keeps soft-deleted people out of active squad email sets but in scoped Removed lists", () => {
    const base = registry();
    const withRemoved: AccessRegistry = {
      ...base,
      users: [
        ...base.users,
        {
          email: "gone@example.com",
          role: "editor",
          squadId: "ship",
          deletedAt: "2026-12-11T00:00:00.000Z",
        },
      ],
    };
    expect([...emailsOnSquad(withRemoved, "ship")].sort()).toEqual(["lead@example.com", "shared@example.com"]);
    const scoped = scopeAccessRegistry(withRemoved, ["ship"]);
    expect(scoped.users.map((user) => user.email).sort()).toEqual([
      "gone@example.com",
      "lead@example.com",
      "shared@example.com",
    ]);
  });
});
