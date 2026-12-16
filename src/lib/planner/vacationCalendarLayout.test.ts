import { describe, expect, it } from "vitest";
import { layoutWeekBars, vacationColorAt, VACATION_PERSON_COLORS } from "./vacationCalendarLayout";

const week = ["2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09"];

describe("layoutWeekBars", () => {
  it("draws one connected bar per range, squared where it carries over from another week", () => {
    const bars = layoutWeekBars(week, [{ personId: "a", startDate: "2026-12-30", endDate: "2027-01-05" }]);
    expect(bars).toEqual([{ personId: "a", startCol: 0, endCol: 2, lane: 0, startsHere: false, endsHere: true }]);
  });

  it("stacks overlapping bars in lanes and reuses a lane when they do not overlap", () => {
    const bars = layoutWeekBars(week, [
      { personId: "a", startDate: "2027-01-04", endDate: "2027-01-06" },
      { personId: "b", startDate: "2027-01-05", endDate: "2027-01-12" },
      { personId: "c", startDate: "2027-01-03", endDate: "2027-01-03" },
    ]);
    const lane = (id: string) => bars.find((bar) => bar.personId === id)?.lane;
    expect(lane("b")).toBe(0);
    expect(lane("a")).toBe(1);
    expect(lane("c")).toBe(0);
    expect(bars.find((bar) => bar.personId === "b")).toMatchObject({ startCol: 2, endCol: 6, endsHere: false });
  });

  it("ignores ranges outside the week", () => {
    expect(layoutWeekBars(week, [{ personId: "a", startDate: "2027-02-01", endDate: "2027-02-02" }])).toEqual([]);
  });
});

describe("vacationColorAt", () => {
  it("gives different colours to the first 16 people", () => {
    const colours = new Set(Array.from({ length: 16 }, (_, index) => vacationColorAt(index)[0]));
    expect(colours.size).toBe(VACATION_PERSON_COLORS.length);
    expect(vacationColorAt(16)).toEqual(vacationColorAt(0));
  });
});
