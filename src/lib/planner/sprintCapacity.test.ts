import { describe, expect, it } from "vitest";
import type { Config, Resource } from "@/lib/scheduler/types";
import { withFullSprintCapacity } from "./sprintCapacity";

const config: Config = {
  sprintStartDate: "2026-12-06",
  planningSunday: "2026-12-06",
  extraHolidays: [],
  hoursPerDay: 8,
  sprintWorkingDays: 10,
  sprintEndDate: null,
  theme: "ocean",
};

describe("withFullSprintCapacity", () => {
  it("gives every person, including 0-hour and part-time rows, the sprint's full hours", () => {
    const resources = [
      { name: "A", type: "BE", capacityHours: 60, ourSquadHours: 60 },
      { name: "B", type: "FE", capacityHours: 80, ourSquadHours: 64 },
      { name: "C", type: "QC", capacityHours: 0, ourSquadHours: 0 },
    ] as Resource[];
    expect(withFullSprintCapacity(resources, config).map((r) => [r.capacityHours, r.ourSquadHours])).toEqual([
      [72, 72],
      [72, 72],
      [72, 72],
    ]);
  });
});
