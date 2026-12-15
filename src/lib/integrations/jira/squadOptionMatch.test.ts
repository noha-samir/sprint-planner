import { describe, expect, it } from "vitest";
import { optionIdMatchingName, squadOptionSearchJql, squadRestFieldId } from "./squadOptionMatch";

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
