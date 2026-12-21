/** Tests for the pull banner update after a pull. */
import { describe, expect, it } from "vitest";
import { pullSuggestionAfterPull } from "./pullSuggestionAfterPull";

const suggestion = {
  changed: [
    { taskId: "t1", storyName: "Story one" },
    { taskId: "t2", storyName: "Story two" },
  ],
  newStories: [{ key: "ABC-1", summary: "New ticket" }],
};

describe("pullSuggestionAfterPull", () => {
  it("hides the banner once every suggested story was pulled and every new ticket added", () => {
    expect(pullSuggestionAfterPull(suggestion, new Set(["t1", "t2"]), new Set(["ABC-1"]))).toBeNull();
  });

  it("keeps the stories the pull did not handle", () => {
    expect(pullSuggestionAfterPull(suggestion, new Set(["t1"]), new Set())).toEqual({
      changed: [{ taskId: "t2", storyName: "Story two" }],
      newStories: [{ key: "ABC-1", summary: "New ticket" }],
    });
  });

  it("matches new tickets by key in any case", () => {
    const lower = { changed: [], newStories: [{ key: "abc-1", summary: "New ticket" }] };
    expect(pullSuggestionAfterPull(lower, new Set(), new Set(["ABC-1"]))).toBeNull();
  });

  it("returns the same suggestion when nothing changed, and null for no suggestion", () => {
    expect(pullSuggestionAfterPull(suggestion, new Set(["other"]), new Set(["XYZ-9"]))).toBe(suggestion);
    expect(pullSuggestionAfterPull(null, new Set(["t1"]), new Set())).toBeNull();
  });
});
