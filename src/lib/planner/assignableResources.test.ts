import { describe, expect, it } from "vitest";
import { filterAssignableResources } from "./assignableResources";

describe("filterAssignableResources", () => {
  const resources = [{ name: "Ada Lovelace" }, { name: "Grace Hopper" }, { name: "Linus" }];

  it("keeps everyone when nobody is removed", () => {
    const people = [{ name: "Ada Lovelace" }, { name: "Grace Hopper", removed: false }];
    expect(filterAssignableResources(resources, people)).toBe(resources);
  });

  it("drops removed people by name ignoring case", () => {
    const people = [{ name: "grace hopper", removed: true }, { name: "Ada Lovelace" }];
    expect(filterAssignableResources(resources, people).map((row) => row.name)).toEqual(["Ada Lovelace", "Linus"]);
  });
});
