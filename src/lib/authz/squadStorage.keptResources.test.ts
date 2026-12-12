import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));

import { pickKeptMemberResources } from "./squadStorage";

const saved = (name: string, jiraAccountId: string | null) => ({ name, jiraAccountId, type: "BE" as const });

describe("pickKeptMemberResources", () => {
  const members = new Set(["acct-ada", "acct-bob"]);

  it("keeps a squad member's row that the board did not send", () => {
    const kept = pickKeptMemberResources(
      [saved("Ada", "acct-ada"), saved("Cara", "acct-cara")],
      [{ name: "Cara", jiraAccountId: "acct-cara" }],
      members,
    );
    expect(kept.map((row) => row.name)).toEqual(["Ada"]);
  });

  it("drops a row whose person no longer has a home or borrow here", () => {
    expect(pickKeptMemberResources([saved("Cara", "acct-cara")], [], members)).toEqual([]);
  });

  it("does not duplicate a person the board sent under a new name", () => {
    expect(
      pickKeptMemberResources([saved("Ada", "acct-ada")], [{ name: "Ada Lovelace", jiraAccountId: "acct-ada" }], members),
    ).toEqual([]);
  });

  it("does not duplicate a name the board sent without an account id", () => {
    expect(pickKeptMemberResources([saved("Bob", "acct-bob")], [{ name: "bob", jiraAccountId: null }], members)).toEqual(
      [],
    );
  });

  it("never keeps a row with no person key", () => {
    expect(pickKeptMemberResources([saved("Ghost", null)], [], members)).toEqual([]);
  });
});
