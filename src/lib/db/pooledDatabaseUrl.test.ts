import { describe, expect, it } from "vitest";
import { pooledDatabaseUrl } from "./pooledDatabaseUrl";

describe("pooledDatabaseUrl", () => {
  it("leaves a direct connection unchanged", () => {
    const direct = "postgresql://user:secret@ep-example.c-4.eu-central-1.aws.neon.tech/neondb?sslmode=require";
    expect(pooledDatabaseUrl(direct)).toBe(direct);
    expect(pooledDatabaseUrl(undefined)).toBeUndefined();
  });

  it("caps the pool on the Neon pooler and keeps prepared statements on", () => {
    const pooled =
      "postgresql://user:secret@ep-example-pooler.c-4.eu-central-1.aws.neon.tech/neondb?sslmode=require";
    expect(pooledDatabaseUrl(pooled)).toBe(
      "postgresql://user:secret@ep-example-pooler.c-4.eu-central-1.aws.neon.tech/neondb?sslmode=require&connection_limit=5",
    );
  });

  it("removes pgbouncer=true and keeps an explicit pool limit", () => {
    const pooled =
      "postgresql://user:secret@ep-example-pooler.c-4.eu-central-1.aws.neon.tech/neondb?pgbouncer=true&connection_limit=1";
    expect(pooledDatabaseUrl(pooled)).toBe(
      "postgresql://user:secret@ep-example-pooler.c-4.eu-central-1.aws.neon.tech/neondb?connection_limit=1",
    );
  });
});
