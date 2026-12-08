import { describe, expect, it } from "vitest";
import { placementForAccess } from "./personAccess";

const names = new Map([
  ["ship", "Ship"],
  ["ventures", "Ventures"],
]);

describe("placementForAccess", () => {
  it("keeps a user whose access squad is the open squad", () => {
    expect(placementForAccess("ship", [{ role: "editor", squadId: "ship", title: "Backend" }], [], names)).toEqual({
      onSquadAccess: true,
      accessSquadName: null,
      accessTitle: "Backend",
    });
  });

  it("keeps a super admin on every squad", () => {
    expect(placementForAccess("ship", [{ role: "super_admin", squadId: null, title: "Engineering Manager" }], [], names)).toEqual({
      onSquadAccess: true,
      accessSquadName: null,
      accessTitle: "Engineering Manager",
    });
  });

  it("keeps someone with an extra membership on this squad", () => {
    expect(placementForAccess("ship", [{ role: "editor", squadId: "ventures", title: "Frontend" }], ["ship"], names)).toEqual({
      onSquadAccess: true,
      accessSquadName: null,
      accessTitle: "Frontend",
    });
  });

  it("sends a user whose access squad is elsewhere to that squad", () => {
    expect(placementForAccess("ship", [{ role: "em", squadId: "ventures", title: "Quality Control" }], [], names)).toEqual({
      onSquadAccess: false,
      accessSquadName: "Ventures",
      accessTitle: "Quality Control",
    });
  });

  it("sends someone with no access user off this squad", () => {
    expect(placementForAccess("ship", [], [], names)).toEqual({
      onSquadAccess: false,
      accessSquadName: null,
      accessTitle: null,
    });
  });
});
