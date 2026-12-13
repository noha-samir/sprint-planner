import { describe, expect, it } from "vitest";
import {
  borrowedHomeSquadLabel,
  canBorrowHomeOntoSquad,
  filterNoHomeBorrowPeople,
  NO_HOME_BORROW_SOURCE,
  NO_HOME_SQUAD_LABEL,
} from "./noHomeBorrow";

describe("noHomeBorrow", () => {
  it("exports the query sentinel used by the borrow modal", () => {
    expect(NO_HOME_BORROW_SOURCE).toBe("no-home");
  });

  it("lists only float people marked noHome and not removed", () => {
    const homes = [
      { jiraAccountId: "a1", resourceName: "Float A", squadId: null },
      { jiraAccountId: "a2", resourceName: "Home B", squadId: "south" },
      { jiraAccountId: "a3", resourceName: "Float C", squadId: null },
      { jiraAccountId: "a4", resourceName: "Float D", squadId: null },
    ];
    const usersByAccount = new Map([
      ["a1", { email: "a@x.com", title: "Backend", noHome: true, deletedAt: null }],
      ["a2", { email: "b@x.com", title: "Frontend", noHome: false, deletedAt: null }],
      ["a3", { email: "c@x.com", title: "Mobile", noHome: false, deletedAt: null }],
      ["a4", { email: "d@x.com", title: "Backend", noHome: true, deletedAt: new Date() }],
    ]);

    expect(filterNoHomeBorrowPeople(homes, usersByAccount)).toEqual([
      { accountId: "a1", displayName: "Float A", email: "a@x.com", title: "Backend" },
    ]);
  });

  it("allows borrow when home squad is null", () => {
    expect(canBorrowHomeOntoSquad({ squadId: null }, "south")).toEqual({ ok: true });
  });

  it("blocks borrow onto the same home squad", () => {
    expect(canBorrowHomeOntoSquad({ squadId: "south" }, "south")).toEqual({ ok: false, reason: "same-squad" });
  });

  it("blocks borrow when no PersonHome exists", () => {
    expect(canBorrowHomeOntoSquad(null, "south")).toEqual({ ok: false, reason: "missing" });
  });

  it("labels null home squads as No home", () => {
    expect(borrowedHomeSquadLabel(null)).toBe(NO_HOME_SQUAD_LABEL);
    expect(borrowedHomeSquadLabel(undefined)).toBe(NO_HOME_SQUAD_LABEL);
    expect(borrowedHomeSquadLabel("South")).toBe("South");
  });
});
