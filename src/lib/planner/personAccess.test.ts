import { describe, expect, it } from "vitest";
import { placementForAccess } from "./personAccess";

const names = new Map([
  ["south", "South"],
  ["north", "North"],
]);

describe("placementForAccess", () => {
  it("keeps a user whose access squad is the open squad", () => {
    expect(placementForAccess("south", [{ role: "editor", squadId: "south", title: "Backend" }], [], names)).toEqual({
      onSquadAccess: true,
      accessSquadName: null,
      accessTitle: "Backend",
    });
  });

  it("keeps a super admin on every squad", () => {
    expect(placementForAccess("south", [{ role: "super_admin", squadId: null, title: "Engineering Manager" }], [], names)).toEqual({
      onSquadAccess: true,
      accessSquadName: null,
      accessTitle: "Engineering Manager",
    });
  });

  it("keeps someone with an extra membership on this squad", () => {
    expect(placementForAccess("south", [{ role: "editor", squadId: "north", title: "Frontend" }], ["south"], names)).toEqual({
      onSquadAccess: true,
      accessSquadName: null,
      accessTitle: "Frontend",
    });
  });

  it("sends a user whose access squad is elsewhere to that squad", () => {
    expect(placementForAccess("south", [{ role: "em", squadId: "north", title: "Quality Control" }], [], names)).toEqual({
      onSquadAccess: false,
      accessSquadName: "North",
      accessTitle: "Quality Control",
    });
  });

  it("sends someone with no access user off this squad", () => {
    expect(placementForAccess("south", [], [], names)).toEqual({
      onSquadAccess: false,
      accessSquadName: null,
      accessTitle: null,
    });
  });
});
