import { describe, expect, it } from "vitest";
import { schedule } from "./engine";
import type { Config, Resource, Task } from "./types";

const config: Config = {
  sprintStartDate: "2026-05-04",
  planningSunday: "2026-05-03",
  extraHolidays: [],
  hoursPerDay: 6,
  sprintWorkingDays: 10,
  theme: "ocean",
};

const task = {
  id: "t1",
  storyName: "One",
  storyLink: "",
  poPriority: 1,
  feDevs: [],
  feHours: 0,
  beDevs: ["Ada"],
  beHours: 6,
  androidDevs: [],
  androidHours: 0,
  iosDevs: [],
  iosHours: 0,
  needsIos: false,
  integrationHours: 0,
  qcs: [],
  qcHours: 0,
  bufferHours: 0,
  status: "To Do",
} as Task;

describe("personOffDays", () => {
  it("moves a home person's work past their day off", () => {
    const resources: Resource[] = [{ name: "Ada", type: "BE" }];
    const open = schedule([task], resources, config);
    const off = schedule([task], resources, { ...config, personOffDays: { Ada: ["2026-05-04"] } });
    const openEnd = open.tasks[0]?.beBlocks[0]?.end.getTime() ?? 0;
    const offEnd = off.tasks[0]?.beBlocks[0]?.end.getTime() ?? 0;
    expect(offEnd).toBeGreaterThan(openEnd);
  });
});
