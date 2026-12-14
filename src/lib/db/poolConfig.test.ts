import { describe, expect, it } from "vitest";
import { poolConfigFromUrl } from "./poolConfig";

describe("poolConfigFromUrl", () => {
  it("leaves a direct connection unchanged with the driver's default pool", () => {
    const direct = "postgresql://user:secret@ep-example.c-4.eu-central-1.aws.neon.tech/neondb?sslmode=verify-full";
    expect(poolConfigFromUrl(direct)).toEqual({ connectionString: direct });
    expect(poolConfigFromUrl(undefined)).toBeUndefined();
    expect(poolConfigFromUrl("  ")).toBeUndefined();
  });

  it("caps the pool on the Neon pooler and keeps prepared statements on", () => {
    const pooled =
      "postgresql://user:secret@ep-example-pooler.c-4.eu-central-1.aws.neon.tech/neondb?sslmode=require";
    expect(poolConfigFromUrl(pooled)).toEqual({
      connectionString: pooled.replace("sslmode=require", "sslmode=verify-full"),
      max: 5,
    });
  });

  it("removes pgbouncer=true and turns an explicit connection_limit into max", () => {
    const pooled =
      "postgresql://user:secret@ep-example-pooler.c-4.eu-central-1.aws.neon.tech/neondb?pgbouncer=true&connection_limit=1";
    expect(poolConfigFromUrl(pooled)).toEqual({
      connectionString: "postgresql://user:secret@ep-example-pooler.c-4.eu-central-1.aws.neon.tech/neondb",
      max: 1,
    });
  });
});
