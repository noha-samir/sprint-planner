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

describe("personStoryHours", () => {
  const resources: Resource[] = [{ name: "Ada", type: "BE" }];
  const blocksOf = (result: ReturnType<typeof schedule>) =>
    (result.tasks[0]?.beBlocks ?? []).map((block) => ({ start: block.start.toString(), end: block.end.toString(), hours: block.hours }));

  it("books story work only in the hours left after reserved activities", () => {
    // 6 h of work, 3 h of story time a day → two days instead of one.
    const shortDays = { "2026-05-04": 3, "2026-05-05": 3, "2026-05-06": 3 };
    const result = schedule([task], resources, { ...config, personStoryHours: { Ada: shortDays } });
    const end = result.tasks[0]?.beEnd;
    expect(end?.getDate()).toBe(5);
    expect(end?.getHours()).toBe(10 + 3);
    expect(blocksOf(result).reduce((sum, block) => sum + block.hours, 0)).toBe(6);
  });

  it("skips a day that reserved activities fill completely", () => {
    const result = schedule([task], resources, { ...config, personStoryHours: { Ada: { "2026-05-04": 0 } } });
    expect(result.tasks[0]?.beStart?.getDate()).toBe(5);
    expect(result.tasks[0]?.beEnd?.getDate()).toBe(5);
  });

  it("leaves other people and unlisted days on the full hours per day", () => {
    const result = schedule([task], resources, { ...config, personStoryHours: { Someone: { "2026-05-04": 1 } } });
    expect(result.tasks[0]?.beEnd?.getDate()).toBe(4);
  });
});
