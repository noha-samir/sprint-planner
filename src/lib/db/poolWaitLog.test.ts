/** Tests for the P-9 log of requests that wait for a busy database pool. */
import type { Pool } from "pg";
import { describe, expect, it } from "vitest";
import { POOL_WAIT_LOG_EVERY_MS, POOL_WAIT_LOG_MS, watchPoolWaits } from "./poolWaitLog";

/** A pool stand-in: `connect` finishes after `delayMs` on the fake clock; counters are set per test. */
const fakePool = (state: { total: number; idle: number; waiting: number; max: number }) => {
  const clock = { now: 0 };
  let delayMs = 0;
  const pool = {
    options: { max: state.max },
    get totalCount() {
      return state.total;
    },
    get idleCount() {
      return state.idle;
    },
    get waitingCount() {
      return state.waiting;
    },
    connect(callback?: (error: Error | undefined, client: unknown) => void) {
      clock.now += delayMs;
      if (callback) {
        callback(undefined, { id: "client" });
        return undefined;
      }
      return Promise.resolve({ id: "client" });
    },
  };
  return { pool: pool as unknown as Pool, clock, setDelay: (ms: number) => (delayMs = ms) };
};

const watch = (state: { total: number; idle: number; waiting: number; max: number }) => {
  const { pool, clock, setDelay } = fakePool(state);
  const lines: string[] = [];
  watchPoolWaits(pool, { now: () => clock.now, write: (line) => lines.push(line) });
  return { pool, clock, setDelay, lines };
};

describe("watchPoolWaits", () => {
  it("logs a long wait when every connection is busy, with numbers only", async () => {
    const { pool, setDelay, lines } = watch({ total: 5, idle: 0, waiting: 3, max: 5 });
    setDelay(POOL_WAIT_LOG_MS + 200);
    await expect(pool.connect()).resolves.toEqual({ id: "client" });
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({
      level: "warn",
      message: "db_pool_wait",
      waitMs: POOL_WAIT_LOG_MS + 200,
      max: 5,
      busy: 5,
      waiting: 3,
      skippedSinceLastLog: 0,
    });
  });

  it("ignores short waits and waits while the pool still had room (a new connection opening)", async () => {
    const busy = watch({ total: 5, idle: 0, waiting: 1, max: 5 });
    busy.setDelay(POOL_WAIT_LOG_MS - 1);
    await busy.pool.connect();
    expect(busy.lines).toEqual([]);

    const room = watch({ total: 2, idle: 0, waiting: 0, max: 5 });
    room.setDelay(POOL_WAIT_LOG_MS * 4);
    await room.pool.connect();
    expect(room.lines).toEqual([]);
  });

  it("logs at most once a minute and counts the waits skipped in between", async () => {
    const { pool, clock, setDelay, lines } = watch({ total: 5, idle: 0, waiting: 2, max: 5 });
    setDelay(POOL_WAIT_LOG_MS);
    await pool.connect();
    await pool.connect();
    await pool.connect();
    expect(lines).toHaveLength(1);
    clock.now += POOL_WAIT_LOG_EVERY_MS;
    await pool.connect();
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[1]).skippedSinceLastLog).toBe(2);
  });

  it("keeps the callback form that pool.query uses", () => {
    const { pool, setDelay, lines } = watch({ total: 5, idle: 0, waiting: 1, max: 5 });
    setDelay(POOL_WAIT_LOG_MS);
    const received: unknown[] = [];
    (pool.connect as unknown as (callback: (error: unknown, client: unknown) => void) => void)((error, client) =>
      received.push(error, client),
    );
    expect(received).toEqual([undefined, { id: "client" }]);
    expect(lines).toHaveLength(1);
  });
});
