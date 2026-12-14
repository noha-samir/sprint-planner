import { describe, expect, it } from "vitest";
import { inOrder } from "./inOrder";

/** A thenable that starts only when awaited, like a Prisma query. */
const lazy = <T>(value: T, log: string[], name: string, delayMs: number): PromiseLike<T> => ({
  then: (resolve, reject) => {
    log.push(`start ${name}`);
    return new Promise<T>((done) => setTimeout(() => {
      log.push(`end ${name}`);
      done(value);
    }, delayMs)).then(resolve, reject);
  },
});

describe("inOrder", () => {
  it("runs one query at a time and keeps the order of results", async () => {
    const log: string[] = [];
    const [a, b] = await inOrder([lazy(1, log, "a", 10), lazy("two", log, "b", 1)]);
    expect([a, b]).toEqual([1, "two"]);
    expect(log).toEqual(["start a", "end a", "start b", "end b"]);
  });
});
