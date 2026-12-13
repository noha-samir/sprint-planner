import { beforeEach, describe, expect, it, vi } from "vitest";

const findUsers = vi.fn();
const countUsers = vi.fn();

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    user: {
      findMany: (...args: unknown[]) => findUsers(...args),
      count: (...args: unknown[]) => countUsers(...args),
    },
  },
}));

import { assertActiveSuperAdminRemains, isActiveSuperAdmin } from "./registry";

const activeAdmin = { role: "super_admin", deletedAt: null, plannerAccess: true };

describe("isActiveSuperAdmin", () => {
  it("is true only for a super admin who can sign in and is not removed", () => {
    expect(isActiveSuperAdmin({ role: "super_admin" })).toBe(true);
    expect(isActiveSuperAdmin({ role: "super_admin", plannerAccess: false })).toBe(false);
    expect(isActiveSuperAdmin({ role: "super_admin", deletedAt: "2026-12-01T00:00:00.000Z" })).toBe(false);
    expect(isActiveSuperAdmin({ role: "em" })).toBe(false);
  });
});

describe("assertActiveSuperAdminRemains", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("allows the change when the person stays an active super admin", async () => {
    await expect(assertActiveSuperAdminRemains(["admin@example.com"], true)).resolves.toBeUndefined();
    expect(findUsers).not.toHaveBeenCalled();
  });

  it("allows changing someone who is not an active super admin", async () => {
    findUsers.mockResolvedValue([{ role: "editor", deletedAt: null, plannerAccess: true }]);
    await expect(assertActiveSuperAdminRemains(["dev@example.com"], false)).resolves.toBeUndefined();
    expect(countUsers).not.toHaveBeenCalled();
  });

  it("allows removing a super admin when another active one remains", async () => {
    findUsers.mockResolvedValue([activeAdmin]);
    countUsers.mockResolvedValue(1);
    await expect(assertActiveSuperAdminRemains(["Admin@Example.com"], false)).resolves.toBeUndefined();
    expect(countUsers).toHaveBeenCalledWith({
      where: { role: "super_admin", deletedAt: null, plannerAccess: true, email: { notIn: ["admin@example.com"] } },
    });
  });

  it("refuses to remove, demote or disable the last active super admin", async () => {
    findUsers.mockResolvedValue([activeAdmin]);
    countUsers.mockResolvedValue(0);
    await expect(assertActiveSuperAdminRemains(["admin@example.com"], false)).rejects.toMatchObject({
      status: 400,
      message: "At least one active Super Admin must remain.",
    });
  });
});
