import { describe, expect, it } from "vitest";
import { deliveryRemaining, formatClock, formatRemaining, listEstimateMs } from "./deliveryLoadClock";

describe("delivery load clock", () => {
  it("uses a longer first guess for a longer period", () => {
    expect(listEstimateMs("last-month", "", "")).toBeLessThan(listEstimateMs("last-6-months", "", ""));
    expect(listEstimateMs("custom", "2026-01-01", "2026-01-15")).toBeLessThan(
      listEstimateMs("custom", "2026-01-01", "2026-06-01"),
    );
  });

  it("counts the search guess down, then marks an overrun", () => {
    expect(deliveryRemaining(10_000, 40_000, null)).toEqual({ remainingMs: 30_000, listOverrun: false });
    expect(deliveryRemaining(40_000, 40_000, null)).toEqual({ remainingMs: 0, listOverrun: true });
  });

  it("estimates the flags phase from the average batch time", () => {
    expect(
      deliveryRemaining(50_000, 40_000, { batchesDone: 1, batchesTotal: 4, batchMs: 5_000 }),
    ).toEqual({ remainingMs: 15_000, listOverrun: false });
    expect(
      deliveryRemaining(70_000, 40_000, { batchesDone: 4, batchesTotal: 4, batchMs: 5_000 }),
    ).toEqual({ remainingMs: 0, listOverrun: false });
  });

  it("formats the clock and the remaining time", () => {
    expect(formatClock(65_000)).toBe("1:05");
    expect(formatRemaining(45_000)).toBe("45s");
    expect(formatRemaining(65_000)).toBe("1m 05s");
  });
});
