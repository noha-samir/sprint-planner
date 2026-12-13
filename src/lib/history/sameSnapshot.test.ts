import { describe, expect, it } from "vitest";
import { isSameArchive, stableStringify } from "./sameSnapshot";

describe("stableStringify", () => {
  it("ignores key order and undefined fields", () => {
    expect(stableStringify({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: undefined } })).toBe(
      stableStringify({ a: { d: [1, { x: 1, y: 2 }] }, b: 1 }),
    );
  });

  it("keeps array order", () => {
    expect(stableStringify([1, 2])).not.toBe(stableStringify([2, 1]));
  });
});

describe("isSameArchive", () => {
  const base = {
    sprintStartDate: "2026-12-06",
    tasks: [{ id: "t1", storyName: "A", beHours: 4 }],
    resources: [{ name: "P1", type: "BE", capacityHours: 72 }],
    config: { sprintStartDate: "2026-12-06", hoursPerDay: 8 },
  };

  it("is true for the same content stored with a different key order", () => {
    const stored = {
      ...base,
      tasks: [{ beHours: 4, storyName: "A", id: "t1" }],
      config: { hoursPerDay: 8, sprintStartDate: "2026-12-06" },
    };
    expect(isSameArchive(stored, base)).toBe(true);
  });

  it("is false when the sprint, a task, a person or a setting differs", () => {
    expect(isSameArchive(base, { ...base, sprintStartDate: "2026-12-20" })).toBe(false);
    expect(isSameArchive(base, { ...base, tasks: [{ id: "t1", storyName: "A", beHours: 5 }] })).toBe(false);
    expect(isSameArchive(base, { ...base, resources: [] })).toBe(false);
    expect(isSameArchive(base, { ...base, config: { ...base.config, hoursPerDay: 6 } })).toBe(false);
  });
});
