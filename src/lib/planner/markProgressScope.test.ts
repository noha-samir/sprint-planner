import { describe, expect, it } from "vitest";
import type { ScheduleResult } from "@/lib/scheduler/types";
import { markProgressTaskIds, mergeMarkProgressSchedule, taskIncludedInMarkProgress } from "./markProgressScope";

const story = (id: string, isEmStory = false, issueType = "Story") => ({ id, isEmStory, issueType });

describe("mark progress scope", () => {
  it("includes EM stories in both choices and technical tasks only with them", () => {
    const em = story("em", true);
    const technical = story("tech", false, "Technical Task");
    const team = story("team");

    expect(taskIncludedInMarkProgress(em, "em")).toBe(true);
    expect(taskIncludedInMarkProgress(technical, "em")).toBe(false);
    expect(taskIncludedInMarkProgress(team, "em")).toBe(false);
    expect(taskIncludedInMarkProgress(technical, "em-and-technical")).toBe(true);
    expect(taskIncludedInMarkProgress(team, "em-and-technical")).toBe(false);
    expect(markProgressTaskIds([em, technical, team], "em")).toEqual(["em"]);
    expect(markProgressTaskIds([em, technical, team], "em-and-technical")).toEqual(["em", "tech"]);
  });

  it("keeps unmarked stories on their previous dates and replans the ones in scope", () => {
    const previous = {
      sprintEndDate: new Date("2026-05-14T17:00:00.000Z"),
      tasks: [
        { id: "em", uatReleaseDate: new Date("2026-05-10T00:00:00.000Z") },
        { id: "team", uatReleaseDate: new Date("2026-05-12T00:00:00.000Z") },
      ],
    } as ScheduleResult;
    const fresh = {
      sprintEndDate: new Date("2026-05-20T17:00:00.000Z"),
      tasks: [
        { id: "em", uatReleaseDate: new Date("2026-05-18T00:00:00.000Z") },
        { id: "team", uatReleaseDate: new Date("2026-05-19T00:00:00.000Z") },
        { id: "new-team", uatReleaseDate: new Date("2026-05-21T00:00:00.000Z") },
      ],
    } as ScheduleResult;

    const merged = mergeMarkProgressSchedule(previous, fresh, new Set(["em"]));

    expect(merged.tasks.find((task) => task.id === "em")?.uatReleaseDate?.toISOString()).toBe(
      "2026-05-18T00:00:00.000Z",
    );
    expect(merged.tasks.find((task) => task.id === "team")?.uatReleaseDate?.toISOString()).toBe(
      "2026-05-12T00:00:00.000Z",
    );
    expect(merged.tasks.find((task) => task.id === "new-team")?.uatReleaseDate?.toISOString()).toBe(
      "2026-05-21T00:00:00.000Z",
    );
    expect(merged.sprintEndDate.toISOString()).toBe("2026-05-20T17:00:00.000Z");
  });
});
