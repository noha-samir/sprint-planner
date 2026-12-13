import { describe, expect, it } from "vitest";
import { PERSON_TITLES } from "@/lib/access/personTitle";
import {
  personIsTracked,
  personPlacementSquadOptions,
  personPlacementTitleOptions,
  placementCanSave,
} from "./personPlacement";

const squads = [
  { id: "north", name: "North" },
  { id: "south", name: "South" },
];

describe("person placement", () => {
  it("stays not tracked until both title and squad are saved", () => {
    expect(personIsTracked(null, null)).toBe(false);
    expect(personIsTracked("Backend", null)).toBe(false);
    expect(personIsTracked(null, "north")).toBe(false);
    expect(personIsTracked("Backend", "north")).toBe(true);
  });

  it("enables save only when both values are set and one changed", () => {
    expect(placementCanSave("", "", "", "")).toBe(false);
    expect(placementCanSave("Backend", "", "", "")).toBe(false);
    expect(placementCanSave("", "north", "", "")).toBe(false);
    expect(placementCanSave("Backend", "north", "Backend", "north")).toBe(false);
    expect(placementCanSave("Frontend", "north", "Backend", "north")).toBe(true);
    expect(placementCanSave("Backend", "south", "Backend", "north")).toBe(true);
    expect(placementCanSave("Backend", "north", "Backend", "north")).toBe(false);
  });

  it("offers every title and squad for a manager and a delivery person", () => {
    const titles = personPlacementTitleOptions().map((option) => option.value);
    expect(titles).toEqual([...PERSON_TITLES]);
    expect(titles).toContain("Engineering Manager");
    expect(titles).toContain("Backend");
    expect(personPlacementSquadOptions(squads)).toEqual([
      { value: "north", label: "North" },
      { value: "south", label: "South" },
    ]);
  });
});
