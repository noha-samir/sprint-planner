import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { poolConfigFromUrl } from "./poolConfig";

/**
 * The one place a PrismaClient is built (app, access registry, seed and scripts).
 * Prisma 7 needs a driver adapter; this uses `pg` through `@prisma/adapter-pg`.
 * A missing URL fails on the first query, not at import, as before.
 * @param url - Database URL; defaults to DATABASE_URL.
 */
export const createPrismaClient = (url: string | undefined = process.env.DATABASE_URL): PrismaClient => {
  const config = poolConfigFromUrl(url) ?? { connectionString: "" };
  return new PrismaClient({
    adapter: new PrismaPg(config),
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
};
