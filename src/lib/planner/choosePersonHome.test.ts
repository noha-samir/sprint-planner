import { describe, expect, it, vi } from "vitest";

const tx = vi.hoisted(() => ({
  personHome: { upsert: vi.fn(async () => ({})), findUnique: vi.fn(async () => ({ squadId: "alpha" })) },
  personBorrow: { upsert: vi.fn(async () => ({})) },
  jiraAccount: { findFirst: vi.fn(async () => ({ email: "ada@example.com" })) },
  user: { updateMany: vi.fn(async () => ({ count: 1 })) },
}));
const transaction = vi.hoisted(() => vi.fn(async (run: (client: unknown) => Promise<unknown>) => run(tx)));

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    jiraAssigneeMap: {
      findMany: vi.fn(async () => [
        { squadId: "alpha", resourceName: "Ada" },
        { squadId: "beta", resourceName: "Ada" },
      ]),
    },
    $transaction: transaction,
  },
}));

import { choosePersonHome } from "./personRoster";

describe("choosePersonHome", () => {
  it("writes the home, the borrows and the Access mirror in one transaction", async () => {
    await choosePersonHome("acct-1", "alpha");
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(tx.personHome.upsert).toHaveBeenCalledTimes(1);
    expect(tx.personBorrow.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ create: expect.objectContaining({ borrowingSquadId: "beta" }) }),
    );
    expect(tx.user.updateMany).toHaveBeenCalledWith({
      where: { email: "ada@example.com" },
      data: { squadId: "alpha", noHome: false, jiraAccountId: "acct-1" },
    });
  });
});
