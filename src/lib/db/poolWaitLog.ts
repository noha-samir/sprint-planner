/**
 * P-9: shows whether requests queue for a database connection. When every pooled connection is busy and a request
 * waits at least POOL_WAIT_LOG_MS for one, a warn line with numbers only (no query, no data) is written, at most once
 * per POOL_WAIT_LOG_EVERY_MS on each server instance. Search the logs for "db_pool_wait".
 * Plain console output: scripts and the seed build clients outside Next, where the app logger cannot load.
 */
import type { Pool } from "pg";

/** A wait for a busy pool at least this long is logged. */
export const POOL_WAIT_LOG_MS = 500;
/** At most one log line per instance in this window; the next line counts the waits skipped in between. */
export const POOL_WAIT_LOG_EVERY_MS = 60_000;

type WatchOptions = {
  /** Clock in milliseconds (tests pass a fake one). */
  now?: () => number;
  /** Where the JSON line goes (tests collect it). */
  write?: (line: string) => void;
};

type ConnectCallback = (...args: unknown[]) => void;

/**
 * Time each `pool.connect` (also used by `pool.query`) and log long waits that happened because the pool was full.
 * A wait for a new connection to open (slow network) is not counted: only waits for a busy pool are.
 * @param pool - The `pg` pool handed to Prisma's adapter.
 * @returns The same pool.
 */
export const watchPoolWaits = <T extends Pool>(pool: T, options: WatchOptions = {}): T => {
  const now = options.now ?? Date.now;
  const write = options.write ?? ((line: string) => console.warn(line));
  const connect = pool.connect.bind(pool) as (callback?: ConnectCallback) => unknown;
  let lastLogAt = Number.NEGATIVE_INFINITY;
  let skipped = 0;

  const report = (startedAt: number, queued: boolean) => {
    if (!queued) return;
    const finishedAt = now();
    const waitMs = finishedAt - startedAt;
    if (waitMs < POOL_WAIT_LOG_MS) return;
    if (finishedAt - lastLogAt < POOL_WAIT_LOG_EVERY_MS) {
      skipped += 1;
      return;
    }
    lastLogAt = finishedAt;
    write(
      JSON.stringify({
        level: "warn",
        message: "db_pool_wait",
        time: new Date().toISOString(),
        waitMs,
        max: pool.options.max,
        busy: pool.totalCount - pool.idleCount,
        waiting: pool.waitingCount,
        skippedSinceLastLog: skipped,
      }),
    );
    skipped = 0;
  };

  const watched = (callback?: ConnectCallback): unknown => {
    const startedAt = now();
    const max = pool.options.max ?? 10;
    const queued = pool.idleCount === 0 && pool.totalCount >= max;
    if (typeof callback === "function") {
      return connect((...args: unknown[]) => {
        report(startedAt, queued);
        callback(...args);
      });
    }
    return (connect() as Promise<unknown>).then(
      (client) => {
        report(startedAt, queued);
        return client;
      },
      (error: unknown) => {
        report(startedAt, queued);
        throw error;
      },
    );
  };
  pool.connect = watched as T["connect"];
  return pool;
};
