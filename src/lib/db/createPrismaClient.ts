import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import pg from "pg";
import { ensureConnectAttemptTimeout } from "./connectTimeout";
import { poolConfigFromUrl } from "./poolConfig";
import { watchPoolWaits } from "./poolWaitLog";

/**
 * The one place a PrismaClient is built (app, access registry, seed and scripts).
 * Prisma 7 needs a driver adapter; this uses `pg` through `@prisma/adapter-pg`.
 * A missing URL fails on the first query, not at import, as before.
 * Each address of the database host gets 2.5 s to connect (Node's 250 ms fails on slow links; see connectTimeout).
 * The pool is built here so long waits for a busy pool are logged ("db_pool_wait", see poolWaitLog); Prisma still
 * ends it on disconnect.
 * @param url - Database URL; defaults to DATABASE_URL.
 */
export const createPrismaClient = (url: string | undefined = process.env.DATABASE_URL): PrismaClient => {
  ensureConnectAttemptTimeout();
  const config = poolConfigFromUrl(url) ?? { connectionString: "" };
  const pool = watchPoolWaits(new pg.Pool(config));
  return new PrismaClient({
    adapter: new PrismaPg(pool, { disposeExternalPool: true }),
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
};
