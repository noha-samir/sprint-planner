import { describe, expect, it } from "vitest";
import { withExtraHoliday, withoutExtraHoliday } from "./publicHolidays";

describe("public holidays", () => {
  it("adds a day once, in order, and ignores an empty or duplicate date", () => {
    expect(withExtraHoliday(["2026-05-07"], "2026-05-04")).toEqual(["2026-05-04", "2026-05-07"]);
    const existing = ["2026-05-07"];
    expect(withExtraHoliday(existing, "2026-05-07")).toBe(existing);
    expect(withExtraHoliday(existing, "  ")).toBe(existing);
  });

  it("removes only the chosen day", () => {
    expect(withoutExtraHoliday(["2026-05-04", "2026-05-07"], "2026-05-04")).toEqual(["2026-05-07"]);
  });
});
