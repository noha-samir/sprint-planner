import { beforeEach, describe, expect, it, vi } from "vitest";

const deleteBorrows = vi.fn();
const findHomes = vi.fn();
const clearHomes = vi.fn();
const updateManyUsers = vi.fn();
const findJiraAccount = vi.fn();

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    personBorrow: { deleteMany: (...args: unknown[]) => deleteBorrows(...args) },
    personHome: {
      findMany: (...args: unknown[]) => findHomes(...args),
      updateMany: (...args: unknown[]) => clearHomes(...args),
    },
    jiraAccount: { findFirst: (...args: unknown[]) => findJiraAccount(...args) },
    user: { updateMany: (...args: unknown[]) => updateManyUsers(...args) },
  },
}));

import { releaseMembership } from "./personRoster";

describe("releaseMembership", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    deleteBorrows.mockResolvedValue({ count: 1 });
    findHomes.mockResolvedValue([{ jiraAccountId: "acct-1" }]);
    clearHomes.mockResolvedValue({ count: 1 });
    findJiraAccount.mockResolvedValue({ email: "ada@example.com" });
    updateManyUsers.mockResolvedValue({ count: 1 });
  });

  it("drops the borrow, keeps the person with no home squad (vacations survive), and clears Access sit squad", async () => {
    await releaseMembership("squad-a", ["acct-1"]);

    expect(deleteBorrows).toHaveBeenCalledWith({
      where: { borrowingSquadId: "squad-a", homeAccountId: { in: ["acct-1"] } },
    });
    expect(clearHomes).toHaveBeenCalledWith({
      where: { squadId: "squad-a", jiraAccountId: { in: ["acct-1"] } },
      data: { squadId: null },
    });
    expect(updateManyUsers).toHaveBeenCalledWith({
      where: { email: "ada@example.com" },
      data: { squadId: null, noHome: false },
    });
  });
});
