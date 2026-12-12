import { describe, expect, it } from "vitest";
import { format } from "date-fns";
import { getSprintSlotCalendarDays, getSprintWindowEnd } from "./calendar";
import type { Config } from "./types";

const base: Config = {
  sprintStartDate: "2026-03-01",
  planningSunday: "2026-03-01",
  extraHolidays: [],
  hoursPerDay: 6,
  sprintWorkingDays: 10,
  theme: "ocean",
};

describe("sprintEndDate", () => {
  it("uses normal slot count when end date is empty", () => {
    expect(getSprintSlotCalendarDays(base)).toHaveLength(10);
  });

  it("stops at the custom end date", () => {
    const slots = getSprintSlotCalendarDays({ ...base, sprintEndDate: "2026-03-05" });
    expect(slots.length).toBeGreaterThan(0);
    expect(format(slots[slots.length - 1]!, "yyyy-MM-dd")).toBe("2026-03-05");
    expect(format(getSprintWindowEnd({ ...base, sprintEndDate: "2026-03-05" }), "yyyy-MM-dd")).toBe(
      "2026-03-05",
    );
  });
});
