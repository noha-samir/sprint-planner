import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cachedStoryComments,
  fetchStoryComments,
  isStoryCommentsFresh,
  prefetchStoryComments,
  storeStoryComments,
} from "./storyCommentsCache";

const list = { total: 1, comments: [] };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("storyCommentsCache", () => {
  it("shares one request between concurrent loads and caches the result", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(list), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const [first, second] = await Promise.all([
      fetchStoryComments("ABC-1", "north"),
      fetchStoryComments("ABC-1", "north"),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first).toEqual(list);
    expect(second).toEqual(list);
    expect(cachedStoryComments("ABC-1")).toEqual(list);
    expect(isStoryCommentsFresh("ABC-1")).toBe(true);
  });

  it("skips prefetching a story fetched moments ago", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(list), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await fetchStoryComments("ABC-2", "north");

    prefetchStoryComments("ABC-2", "north");

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("returns a sign-in hint on 401 and does not cache failures", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "No Jira token." }), { status: 401 })),
    );

    const result = await fetchStoryComments("ABC-3", "north");

    expect(result).toEqual({ error: expect.stringContaining("sign in again") });
    expect(cachedStoryComments("ABC-3")).toBeNull();
  });

  it("keeps local edits without marking them as freshly fetched", () => {
    storeStoryComments("ABC-4", list);
    expect(cachedStoryComments("ABC-4")).toEqual(list);
    expect(isStoryCommentsFresh("ABC-4")).toBe(false);
  });
});
