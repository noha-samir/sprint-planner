import { afterEach, describe, expect, it, vi } from "vitest";
import { createThrottledStorage } from "./throttledStorage";

const memory = () => {
  const data = new Map<string, string>();
  const writes: string[] = [];
  return {
    data,
    writes,
    storage: {
      getItem: (name: string) => data.get(name) ?? null,
      setItem: (name: string, value: string) => {
        writes.push(value);
        data.set(name, value);
      },
      removeItem: (name: string) => void data.delete(name),
    },
  };
};

describe("createThrottledStorage", () => {
  afterEach(() => vi.useRealTimers());

  it("writes only the latest value once per window and reads see the pending value", () => {
    vi.useFakeTimers();
    const target = memory();
    const storage = createThrottledStorage(() => target.storage, 500);
    storage.setItem("board", "1");
    storage.setItem("board", "2");
    storage.setItem("board", "3");
    expect(storage.getItem("board")).toBe("3");
    expect(target.writes).toEqual([]);
    vi.advanceTimersByTime(500);
    expect(target.writes).toEqual(["3"]);
  });

  it("drops a pending write when the item is removed", () => {
    vi.useFakeTimers();
    const target = memory();
    const storage = createThrottledStorage(() => target.storage, 500);
    storage.setItem("board", "1");
    storage.removeItem("board");
    vi.advanceTimersByTime(500);
    expect(target.writes).toEqual([]);
  });
});
