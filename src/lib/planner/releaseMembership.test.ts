import { beforeEach, describe, expect, it, vi } from "vitest";

const deleteBorrows = vi.fn();
const findHomes = vi.fn();
const deleteHomes = vi.fn();
const updateManyUsers = vi.fn();
const findJiraAccount = vi.fn();

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    personBorrow: { deleteMany: (...args: unknown[]) => deleteBorrows(...args) },
    personHome: {
      findMany: (...args: unknown[]) => findHomes(...args),
      deleteMany: (...args: unknown[]) => deleteHomes(...args),
    },
    jiraAccount: { findFirst: (...args: unknown[]) => findJiraAccount(...args) },
    user: { updateMany: (...args: unknown[]) => updateManyUsers(...args) },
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
    findHomes.mockResolvedValue([{ jiraAccountId: "acct-1" }]);
    deleteHomes.mockResolvedValue({ count: 1 });
    findJiraAccount.mockResolvedValue({ email: "ada@example.com" });
    updateManyUsers.mockResolvedValue({ count: 1 });
  });

  it("drops the home or borrow on this squad and clears Access sit squad", async () => {
    await releaseMembership("ventures", ["acct-1"]);

    expect(deleteBorrows).toHaveBeenCalledWith({
      where: { borrowingSquadId: "ventures", homeAccountId: { in: ["acct-1"] } },
    });
    expect(deleteHomes).toHaveBeenCalledWith({
      where: { squadId: "ventures", jiraAccountId: { in: ["acct-1"] } },
    });
    expect(updateManyUsers).toHaveBeenCalledWith({
      where: { email: "ada@example.com" },
      data: { squadId: null, noHome: false },
    });
  });
});
