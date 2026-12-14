/** Environment for the end-to-end tests: the app's .env.local, then .env.e2e (both gitignored). */
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ path: ".env.e2e", override: true, quiet: true });

/**
 * Refuse to run unless both database URLs point at the host named in E2E_ALLOWED_DB_HOST
 * (the start of the staging host name). Tests create and remove their own rows there.
 */
export const assertTestDatabase = (): void => {
  const allowed = process.env.E2E_ALLOWED_DB_HOST?.trim();
  if (!allowed) {
    throw new Error("Set E2E_ALLOWED_DB_HOST in .env.e2e to the start of the test (staging) database host name.");
  }
  for (const key of ["DATABASE_URL", "DIRECT_URL"] as const) {
    const value = process.env[key];
    if (!value) throw new Error(`${key} is not set.`);
    const host = new URL(value).hostname;
    if (!host.startsWith(allowed)) {
      throw new Error(`${key} does not point at the allowed test database. Nothing was run.`);
    }
  }
};
