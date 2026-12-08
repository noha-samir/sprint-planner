import { describe, expect, it } from "vitest";
import { PERSON_TITLES } from "@/lib/access/personTitle";
import {
  personIsTracked,
  personPlacementSquadOptions,
  personPlacementTitleOptions,
  placementCanSave,
} from "./personPlacement";

const squads = [
  { id: "ventures", name: "Ventures" },
  { id: "ship", name: "Ship" },
];

describe("person placement", () => {
  it("stays not tracked until both title and squad are saved", () => {
    expect(personIsTracked(null, null)).toBe(false);
    expect(personIsTracked("Backend", null)).toBe(false);
    expect(personIsTracked(null, "ventures")).toBe(false);
    expect(personIsTracked("Backend", "ventures")).toBe(true);
  });

  it("enables save only when both values are set and one changed", () => {
    expect(placementCanSave("", "", "", "")).toBe(false);
    expect(placementCanSave("Backend", "", "", "")).toBe(false);
    expect(placementCanSave("", "ventures", "", "")).toBe(false);
    expect(placementCanSave("Backend", "ventures", "Backend", "ventures")).toBe(false);
    expect(placementCanSave("Frontend", "ventures", "Backend", "ventures")).toBe(true);
    expect(placementCanSave("Backend", "ship", "Backend", "ventures")).toBe(true);
    expect(placementCanSave("Backend", "ventures", "Backend", "ventures")).toBe(false);
  });

  it("offers every title and squad for a manager and a delivery person", () => {
    const titles = personPlacementTitleOptions().map((option) => option.value);
    expect(titles).toEqual([...PERSON_TITLES]);
    expect(titles).toContain("Engineering Manager");
    expect(titles).toContain("Backend");
    expect(personPlacementSquadOptions(squads)).toEqual([
      { value: "ventures", label: "Ventures" },
      { value: "ship", label: "Ship" },
    ]);
  });
});
