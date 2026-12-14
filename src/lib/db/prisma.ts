import "server-only";

import type { PrismaClient } from "@prisma/client";
import { createPrismaClient } from "@/lib/db/createPrismaClient";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

// Reuse across hot reloads and warm serverless isolates.
globalForPrisma.prisma = prisma;
