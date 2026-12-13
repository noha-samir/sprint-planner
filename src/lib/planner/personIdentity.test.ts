import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    user: {
      updateMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
    },
    resource: {
      updateMany: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
    jiraAssigneeMap: { findFirst: vi.fn() },
    personHome: { findFirst: vi.fn() },
    personBorrow: { findFirst: vi.fn() },
  },
}));

import { prisma } from "@/lib/db/prisma";
import { linkPersonKeys, resolveAccountIdForResourceName } from "./personIdentity";

describe("personIdentity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("linkPersonKeys stamps User and Resource by account", async () => {
    vi.mocked(prisma.user.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "user-1" } as never);
    vi.mocked(prisma.resource.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.resource.findMany).mockResolvedValue([{ id: "res-1" }] as never);

    const result = await linkPersonKeys({
      accountId: "acc-1",
      email: "a@example.com",
      squadId: "east",
      resourceName: "Ada",
    });

    expect(result.userId).toBe("user-1");
    expect(prisma.user.updateMany).toHaveBeenCalledWith({
      where: { email: "a@example.com" },
      data: { jiraAccountId: "acc-1" },
    });
    expect(prisma.resource.updateMany).toHaveBeenCalled();
  });

  it("resolveAccountIdForResourceName prefers Resource.jiraAccountId", async () => {
    vi.mocked(prisma.resource.findFirst).mockResolvedValue({ jiraAccountId: "acc-9" } as never);
    await expect(resolveAccountIdForResourceName("east", "Ada")).resolves.toBe("acc-9");
    expect(prisma.jiraAssigneeMap.findFirst).not.toHaveBeenCalled();
  });
});
