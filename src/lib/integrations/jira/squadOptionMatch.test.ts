import { describe, expect, it } from "vitest";
import { optionIdMatchingName, otherSquadFromField, squadOptionSearchJql, squadRestFieldId } from "./squadOptionMatch";

describe("optionIdMatchingName", () => {
  it("reads a single select and a multi select", () => {
    expect(optionIdMatchingName({ id: "10067", value: "Alpha" }, "alpha")).toBe("10067");
    expect(optionIdMatchingName([{ id: "1", value: "Other" }, { id: 10597, value: "Beta" }], "Beta")).toBe("10597");
  });

  it("returns null when the name is not one of the options", () => {
    expect(optionIdMatchingName({ id: "10067", value: "Alpha" }, "Harbor")).toBeNull();
    expect(optionIdMatchingName(null, "Alpha")).toBeNull();
    expect(optionIdMatchingName({ id: "1", value: "Alpha" }, "  ")).toBeNull();
  });
});

describe("squadOptionSearchJql", () => {
  it("searches the project field for the saved squad name", () => {
    expect(squadOptionSearchJql("pr", "customfield_10059", "Alpha")).toBe(
      'project = "PR" AND cf[10059] = "Alpha" ORDER BY updated DESC',
    );
  });

  it("returns null when the field or project cannot be searched", () => {
    expect(squadOptionSearchJql("", "customfield_10059", "Alpha")).toBeNull();
    expect(squadOptionSearchJql("PR", "", "Alpha")).toBeNull();
    expect(squadOptionSearchJql("PR", "customfield_10059", "  ")).toBeNull();
  });
});

describe("squadRestFieldId", () => {
  it("normalizes the stored field id", () => {
    expect(squadRestFieldId("customfield_10059")).toBe("customfield_10059");
    expect(squadRestFieldId("10059")).toBe("customfield_10059");
    expect(squadRestFieldId("cf[10059]")).toBe("customfield_10059");
    expect(squadRestFieldId("")).toBeNull();
  });
});

describe("otherSquadFromField", () => {
  it("names the other squad when the field does not include this squad", () => {
    expect(otherSquadFromField({ id: "7", value: "Squad B" }, "5")).toBe("Squad B");
    expect(otherSquadFromField([{ id: "7", value: "Squad B" }, { id: "8", value: "Squad C" }], "5")).toBe(
      "Squad B, Squad C",
    );
    expect(otherSquadFromField({ id: 7 }, "5")).toBe("another squad");
  });

  it("is null when the field includes this squad, is empty, or no option is set up", () => {
    expect(otherSquadFromField({ id: "5", value: "Squad A" }, "5")).toBeNull();
    expect(otherSquadFromField([{ id: "7", value: "Squad B" }, { id: "5", value: "Squad A" }], "5")).toBeNull();
    expect(otherSquadFromField(null, "5")).toBeNull();
    expect(otherSquadFromField([], "5")).toBeNull();
    expect(otherSquadFromField({ id: "7", value: "Squad B" }, " ")).toBeNull();
  });
});
