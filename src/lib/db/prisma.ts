import "server-only";

import { PrismaClient } from "@prisma/client";
import { pooledDatabaseUrl } from "@/lib/db/pooledDatabaseUrl";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

const databaseUrl = pooledDatabaseUrl(process.env.DATABASE_URL);

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    ...(databaseUrl ? { datasources: { db: { url: databaseUrl } } } : {}),
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

// Reuse across hot reloads and warm serverless isolates.
globalForPrisma.prisma = prisma;
