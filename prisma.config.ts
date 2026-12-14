/**
 * Prisma CLI settings (Prisma 7 moved the connection URLs out of schema.prisma).
 * Migrations use DIRECT_URL (Neon's non-pooled host), as `directUrl` did before. The app itself
 * connects through the pg driver adapter in src/lib/db/prisma.ts with the pooled DATABASE_URL.
 * The CLI does not read .env files: the npm scripts load .env.local with dotenv, and Vercel sets
 * the variables itself.
 */
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "" },
});
