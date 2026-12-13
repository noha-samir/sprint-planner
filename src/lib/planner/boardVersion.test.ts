import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ updatedAt: new Map<string, Date>() }));

vi.mock("@/lib/db/prisma", () => {
  const tx = {
    $queryRaw: async (_strings: TemplateStringsArray, squadId: string) => {
      const at = db.updatedAt.get(squadId);
      return at ? [{ updatedAt: at }] : [];
    },
    sprintConfig: {
      update: async ({ where, data }: { where: { squadId: string }; data: { updatedAt: Date } }) => {
        db.updatedAt.set(where.squadId, data.updatedAt);
      },
    },
  };
  return { prisma: { $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) } };
});

import { bumpBoardVersion, trackBoardVersions } from "./boardVersion";
import { nextKnownBoardVersion } from "./boardVersionRule";

const FUTURE = new Date(Date.now() + 60_000);

describe("bumpBoardVersion", () => {
  beforeEach(() => db.updatedAt.clear());

  it("does nothing when the squad has no board", async () => {
    expect(await bumpBoardVersion("alpha")).toBeNull();
  });

  it("always moves the version forward, even when the stored one is ahead of the clock", async () => {
    db.updatedAt.set("alpha", FUTURE);
    const change = await bumpBoardVersion("alpha");
    expect(change?.previous).toBe(FUTURE.toISOString());
    expect(Date.parse(change!.current)).toBe(FUTURE.getTime() + 1);
  });

  it("tracks chained bumps as one change from the first previous to the last current", async () => {
    db.updatedAt.set("alpha", FUTURE);
    const { result, boardVersions } = await trackBoardVersions(async () => {
      await bumpBoardVersion("alpha");
      await bumpBoardVersion("alpha");
      return "done";
    });
    expect(result).toBe("done");
    expect(boardVersions.alpha).toEqual({
      previous: FUTURE.toISOString(),
      current: new Date(FUTURE.getTime() + 2).toISOString(),
    });
  });

  it("drops previous when another writer saved between two bumps", async () => {
    db.updatedAt.set("alpha", FUTURE);
    const { boardVersions } = await trackBoardVersions(async () => {
      await bumpBoardVersion("alpha");
      db.updatedAt.set("alpha", new Date(FUTURE.getTime() + 50));
      await bumpBoardVersion("alpha");
    });
    expect(boardVersions.alpha.previous).toBeNull();
  });
});

describe("nextKnownBoardVersion", () => {
  const prev = "2026-12-13T10:00:00.000Z";
  const cur = "2026-12-13T10:00:05.000Z";

  it("adopts the new version when the tab had seen the previous one", () => {
    expect(nextKnownBoardVersion(prev, { previous: prev, current: cur })).toBe(cur);
  });

  it("keeps the old version when the tab is behind, so its save still gets 409", () => {
    const older = "2026-12-13T09:00:00.000Z";
    expect(nextKnownBoardVersion(older, { previous: prev, current: cur })).toBe(older);
  });

  it("keeps the old version when previous is unknown or no change was made", () => {
    expect(nextKnownBoardVersion(prev, { previous: null, current: cur })).toBe(prev);
    expect(nextKnownBoardVersion(prev, undefined)).toBe(prev);
    expect(nextKnownBoardVersion(null, { previous: prev, current: cur })).toBeNull();
  });
});
