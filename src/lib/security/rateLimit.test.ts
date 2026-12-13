import { describe, expect, it, vi } from "vitest";

const queryRaw = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db/prisma", () => ({
  prisma: { $queryRaw: queryRaw, $executeRaw: vi.fn(async () => 0) },
}));

import { consumeSharedRateLimit, hashRateLimitKey } from "./rateLimit";

const NOW = new Date("2026-12-13T10:00:00.000Z");

/** One database answer: the window count and when it resets, on the database clock. */
const dbAnswer = (count: number, resetInMs: number) => [
  { count, resetAt: new Date(NOW.getTime() + resetInMs), now: NOW },
];

describe("consumeSharedRateLimit", () => {
  it("falls back to the per-instance counter when the database fails", async () => {
    queryRaw.mockImplementation(async () => {
      throw new Error("db down");
    });
    const key = `fallback-${Math.random()}`;
    const first = await consumeSharedRateLimit(key, 1, 60_000);
    const second = await consumeSharedRateLimit(key, 1, 60_000);
    expect([first.ok, second.ok]).toEqual([true, false]);
  });

  it("stores only a hash of the key", async () => {
    queryRaw.mockImplementation(async () => dbAnswer(1, 60_000));
    queryRaw.mockClear();
    await consumeSharedRateLimit("pre-sign-in-email:someone@example.com", 10, 60_000);
    const values = queryRaw.mock.calls[0].slice(1);
    expect(values).toContain(hashRateLimitKey("pre-sign-in-email:someone@example.com"));
    expect(values.join(" ")).not.toContain("someone@example.com");
  });

  it("blocks once the shared count passes the limit, using the database clock", async () => {
    queryRaw.mockImplementation(async () => dbAnswer(11, 30_500));
    expect(await consumeSharedRateLimit("k", 10, 60_000)).toEqual({ ok: false, remaining: 0, retryAfterSec: 31 });
  });

  it("allows hits under the limit", async () => {
    queryRaw.mockImplementation(async () => dbAnswer(3, 60_000));
    expect(await consumeSharedRateLimit("k", 10, 60_000)).toMatchObject({ ok: true, remaining: 7 });
  });
});
