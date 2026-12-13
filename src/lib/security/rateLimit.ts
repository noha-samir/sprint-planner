/**
 * Fixed-window rate limiting.
 *
 * `consumeSharedRateLimit` counts in Postgres (`RateLimitBucket`), so every server instance shares one
 * count. Keys are stored as SHA-256 hashes, never as raw IPs or emails. When the database is not
 * reachable it falls back to `consumeRateLimit`, the per-instance in-memory counter, so sign-in keeps
 * working (with a weaker, per-instance limit) during a database outage.
 */
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db/prisma";

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

/** Delete expired rows on about 1 in this many shared hits. */
const CLEANUP_ONE_IN = 50;

export type RateLimitResult = {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
};

/** Turn a window count into the result shape. */
const toResult = (count: number, limit: number, resetAtMs: number, now: number): RateLimitResult => ({
  ok: count <= limit,
  remaining: Math.max(0, limit - count),
  retryAfterSec: Math.max(1, Math.ceil((resetAtMs - now) / 1000)),
});

/**
 * In-memory counter for this server instance only. Used as the fallback and in tests.
 * @param key - Limiter key, e.g. `pre-sign-in:<ip>`.
 * @param limit - Hits allowed per window.
 * @param windowMs - Window length.
 */
export const consumeRateLimit = (
  key: string,
  limit: number,
  windowMs: number,
): RateLimitResult => {
  const now = Date.now();
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, remaining: Math.max(0, limit - 1), retryAfterSec: Math.ceil(windowMs / 1000) };
  }
  if (existing.count >= limit) {
    return {
      ok: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }
  existing.count += 1;
  return {
    ok: true,
    remaining: Math.max(0, limit - existing.count),
    retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
  };
};

/** SHA-256 of the limiter key, so the table never holds an IP or an email. */
export const hashRateLimitKey = (key: string) => createHash("sha256").update(key).digest("hex");

/**
 * Shared counter across all server instances (one atomic upsert per hit).
 * Falls back to the in-memory counter when the database call fails.
 * @param key - Limiter key, e.g. `pre-sign-in:<ip>`.
 * @param limit - Hits allowed per window.
 * @param windowMs - Window length.
 */
export const consumeSharedRateLimit = async (
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> => {
  const hashed = hashRateLimitKey(key);
  try {
    const rows = await prisma.$queryRaw<Array<{ count: number; resetAt: Date; now: Date }>>`
      INSERT INTO "RateLimitBucket" ("key", "count", "resetAt")
      VALUES (${hashed}, 1, (NOW() AT TIME ZONE 'UTC') + ${windowMs}::double precision * INTERVAL '1 millisecond')
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN "RateLimitBucket"."resetAt" <= (NOW() AT TIME ZONE 'UTC') THEN 1 ELSE "RateLimitBucket"."count" + 1 END,
        "resetAt" = CASE WHEN "RateLimitBucket"."resetAt" <= (NOW() AT TIME ZONE 'UTC')
          THEN (NOW() AT TIME ZONE 'UTC') + ${windowMs}::double precision * INTERVAL '1 millisecond'
          ELSE "RateLimitBucket"."resetAt" END
      RETURNING "count", "resetAt", (NOW() AT TIME ZONE 'UTC')::timestamp(3) AS "now"
    `;
    const row = rows[0];
    if (!row) return consumeRateLimit(key, limit, windowMs);
    if (Math.floor(Math.random() * CLEANUP_ONE_IN) === 0) {
      void prisma.$executeRaw`DELETE FROM "RateLimitBucket" WHERE "resetAt" < (NOW() AT TIME ZONE 'UTC')`.catch(() => undefined);
    }
    // Use the database clock for both values so instance clock drift does not matter.
    return toResult(Number(row.count), limit, row.resetAt.getTime(), row.now.getTime());
  } catch {
    return consumeRateLimit(key, limit, windowMs);
  }
};

/**
 * Client IP from the platform's forwarding headers (first hop of x-forwarded-for).
 * @param request - Incoming request.
 */
export const clientIpFromRequest = (request: Request): string => {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
};
