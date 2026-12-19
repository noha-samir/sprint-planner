/** Browser cache of Capacity Jira hours: stale reads after a new sprint, and a slow load never overwriting a refresh. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { getCapacityJiraState, isReadBeforeSprint, loadCapacityJira, refreshCapacityJiraFromJira } from "./capacityJiraClient";

const body = (fetchedAt: string, hours: number) => ({
  hours: { hoursByAccount: { a: hours }, unassignedHours: 0, subtaskCount: 1, truncated: false, storyKeys: null, fetchedAt },
  lent: [],
  warnings: [],
});

const respond = (value: unknown) => ({ ok: true, json: async () => value }) as Response;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isReadBeforeSprint", () => {
  it("is true only for a read saved before the sprint's first day", () => {
    expect(isReadBeforeSprint("2026-12-19T10:00:00.000Z", "2026-12-20")).toBe(true);
    expect(isReadBeforeSprint("2026-12-21T10:00:00.000Z", "2026-12-20")).toBe(false);
    expect(isReadBeforeSprint("2026-12-19T10:00:00.000Z", null)).toBe(false);
  });
});

describe("loadCapacityJira", () => {
  it("reads Jira again by itself when the saved read is from before the sprint", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(respond(body("2026-12-01T10:00:00.000Z", 3)))
      .mockResolvedValueOnce(respond(body("2026-12-21T10:00:00.000Z", 5)));
    vi.stubGlobal("fetch", fetchMock);
    await loadCapacityJira("stale-squad", false, "2026-12-20");
    await vi.waitFor(() => expect(getCapacityJiraState("stale-squad").body?.hours?.hoursByAccount.a).toBe(5));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: "POST" });
  });

  it("drops a slow load that finishes after a refresh started", async () => {
    let finishLoad: (value: Response) => void = () => {};
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => (finishLoad = resolve)))
      .mockResolvedValueOnce(respond(body("2026-12-21T10:00:00.000Z", 9)));
    vi.stubGlobal("fetch", fetchMock);
    const load = loadCapacityJira("race-squad");
    await refreshCapacityJiraFromJira("race-squad");
    finishLoad(respond(body("2026-12-01T10:00:00.000Z", 1)));
    await load;
    expect(getCapacityJiraState("race-squad").body?.hours?.hoursByAccount.a).toBe(9);
  });
});
