import { beforeEach, describe, expect, it, vi } from "vitest";

const deleteBorrows = vi.fn();
const deleteHomes = vi.fn();
const deleteUser = vi.fn();

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    personBorrow: { deleteMany: (...args: unknown[]) => deleteBorrows(...args) },
    personHome: { deleteMany: (...args: unknown[]) => deleteHomes(...args) },
    user: { delete: (...args: unknown[]) => deleteUser(...args), deleteMany: (...args: unknown[]) => deleteUser(...args) },
  },
}));

vi.mock("@/lib/access/grantReviewerAccess", () => ({
  assignAccessTitle: vi.fn(),
  placeAccessProfile: vi.fn(),
}));

vi.mock("@/lib/access/syncAccessJiraName", () => ({
  syncRosterNameToJira: vi.fn(),
}));

import { releaseMembership } from "./personRoster";

describe("releaseMembership", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    deleteBorrows.mockResolvedValue({ count: 1 });
    deleteHomes.mockResolvedValue({ count: 1 });
  });

  it("drops the home or borrow on this squad and leaves the Access user", async () => {
    await releaseMembership("ventures", ["acct-1"]);

    expect(deleteBorrows).toHaveBeenCalledWith({
      where: { borrowingSquadId: "ventures", homeAccountId: { in: ["acct-1"] } },
    });
    expect(deleteHomes).toHaveBeenCalledWith({
      where: { squadId: "ventures", jiraAccountId: { in: ["acct-1"] } },
    });
    expect(deleteUser).not.toHaveBeenCalled();
  });
});
