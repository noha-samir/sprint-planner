import { describe, expect, it } from "vitest";
import {
  sharedSettingsViolations,
  sprintLifecycleViolations,
  type IncomingSprintState,
  type StoredSprintState,
} from "./sprintLifecycleGuard";

const config = {
  sprintStartDate: "2026-12-06",
  planningSunday: "2026-12-06",
  sprintEndDate: null,
  sprintWorkingDays: 10,
  hoursPerDay: 8,
  workdayStartHour: 10,
  releaseStrategy: "earliestStoriesFirst",
  replanAsOf: "2026-12-08T09:00:00.000Z",
};

const stored = (overrides: Partial<StoredSprintState> = {}): StoredSprintState => ({
  config,
  holidays: ["2026-12-25"],
  meta: { replanAsOf: config.replanAsOf, uatTrackingEnabled: true },
  bufferByTaskId: new Map([["t1", 2]]),
  ...overrides,
});

const incoming = (overrides: Partial<IncomingSprintState> = {}): IncomingSprintState => ({
  config: { ...config },
  holidays: ["2026-12-25"],
  metaReplanAsOf: config.replanAsOf,
  tasks: [{ id: "t1", bufferHours: 2 }],
  ...overrides,
});

describe("sprintLifecycleViolations", () => {
  it("allows an ordinary story edit", () => {
    expect(sprintLifecycleViolations(stored(), incoming({ tasks: [{ id: "t1", bufferHours: 2 }, { id: "t2", bufferHours: 0 }] }))).toEqual([]);
  });

  it("refuses sprint dates, settings and holidays", () => {
    expect(sprintLifecycleViolations(stored(), incoming({ config: { ...config, sprintStartDate: "2026-12-20" } }))).toEqual([
      "sprint dates or settings",
    ]);
    expect(sprintLifecycleViolations(stored(), incoming({ config: { ...config, hoursPerDay: 6 } }))).toEqual([
      "sprint dates or settings",
    ]);
    expect(sprintLifecycleViolations(stored(), incoming({ holidays: [] }))).toEqual(["holidays"]);
  });

  it("refuses Mark Progress (a new re-plan time)", () => {
    const later = "2026-12-10T09:00:00.000Z";
    expect(
      sprintLifecycleViolations(stored(), incoming({ metaReplanAsOf: later, config: { ...config, replanAsOf: later } })),
    ).toEqual(["Mark Progress"]);
  });

  it("lets the app fill in a missing re-plan time once tracking is already on", () => {
    const base = stored({ config: { ...config, replanAsOf: null }, meta: { replanAsOf: null, uatTrackingEnabled: true } });
    expect(sprintLifecycleViolations(base, incoming())).toEqual([]);
  });

  it("refuses the first Mark Progress when tracking was off", () => {
    const base = stored({ config: { ...config, replanAsOf: null }, meta: { replanAsOf: null, uatTrackingEnabled: false } });
    expect(sprintLifecycleViolations(base, incoming())).toEqual(["Mark Progress"]);
  });

  it("refuses buffer hours on existing and new stories", () => {
    expect(sprintLifecycleViolations(stored(), incoming({ tasks: [{ id: "t1", bufferHours: 4 }] }))).toEqual(["buffer hours"]);
    expect(sprintLifecycleViolations(stored(), incoming({ tasks: [{ id: "t9", bufferHours: 1 }] }))).toEqual(["buffer hours"]);
  });

  it("lets the app fill a missing workday start hour", () => {
    const base = stored({ config: { ...config, workdayStartHour: null } });
    expect(sprintLifecycleViolations(base, incoming())).toEqual([]);
  });

  it("allows the first save of a new squad", () => {
    expect(
      sprintLifecycleViolations(
        { config: null, holidays: [], meta: null, bufferByTaskId: new Map() },
        incoming({ holidays: ["2026-12-25"], tasks: [{ id: "t1", bufferHours: 0 }] }),
      ),
    ).toEqual([]);
  });
});

describe("sharedSettingsViolations (engineering manager)", () => {
  const shared = { hoursPerDay: 8, workdayStartHour: 10, holidays: ["2027-01-07"] };

  it("allows sprint dates, length and Mark Progress", () => {
    const later = "2026-12-10T09:00:00.000Z";
    const next = incoming({
      config: { ...config, sprintEndDate: "2026-12-20", sprintWorkingDays: 8, replanAsOf: later },
      metaReplanAsOf: later,
      tasks: [{ id: "t1", bufferHours: 5 }],
    });
    expect(sharedSettingsViolations(stored(), next, shared)).toEqual([]);
  });

  it("refuses the release ordering (super admin only)", () => {
    const next = incoming({ config: { ...config, releaseStrategy: "latestReleaseOnly" } });
    expect(sharedSettingsViolations(stored(), next, shared)).toEqual(["release ordering"]);
  });

  it("refuses hours, workday start or holidays inside the current sprint", () => {
    expect(sharedSettingsViolations(stored(), incoming({ config: { ...config, hoursPerDay: 6 } }), shared)).toHaveLength(1);
    expect(sharedSettingsViolations(stored(), incoming({ holidays: [] }), shared)).toHaveLength(1);
  });

  it("lets a new sprint take the shared settings, and only those", () => {
    const newSprint = { ...config, sprintStartDate: "2026-12-20", planningSunday: "2026-12-20" };
    expect(
      sharedSettingsViolations(stored(), incoming({ config: newSprint, holidays: ["2027-01-07"] }), shared),
    ).toEqual([]);
    expect(
      sharedSettingsViolations(stored(), incoming({ config: { ...newSprint, hoursPerDay: 12 }, holidays: ["2027-01-07"] }), shared),
    ).toHaveLength(1);
  });
});
