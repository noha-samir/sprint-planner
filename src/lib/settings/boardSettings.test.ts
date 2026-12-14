/** Mobile app list rules (A-2): stored ids, names, hiding and validation. */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_MOBILE_APPS,
  findMobileAppByText,
  mobileAppIdFromName,
  mobileAppLabel,
  mobileAppName,
  mobileAppsErrors,
  normalizeMobileAppFlag,
  normalizeMobileApps,
  normalizeStoryStatuses,
  pickableMobileApps,
  removedStoryStatuses,
  storyStatusesErrors,
  storyStatusRenames,
} from "./boardSettings";
import { defaultStoryStatusCatalog } from "@/lib/scheduler/taskStatus";

const apps = [
  { id: "star", name: "Star", hidden: false },
  { id: "hubs", name: "Hubs", hidden: true },
  { id: "courier", name: "Courier", hidden: false },
];

describe("stored app ids", () => {
  it("keeps any id shape, including hidden or unknown apps, and maps the rest to none", () => {
    expect(normalizeMobileAppFlag("star")).toBe("star");
    expect(normalizeMobileAppFlag("Star app")).toBe("star");
    expect(normalizeMobileAppFlag("courier")).toBe("courier");
    expect(normalizeMobileAppFlag("")).toBe("none");
    expect(normalizeMobileAppFlag("none")).toBe("none");
    expect(normalizeMobileAppFlag("two words")).toBe("none");
    expect(normalizeMobileAppFlag(42)).toBe("none");
  });

  it("makes a unique id from a new name", () => {
    expect(mobileAppIdFromName("Courier App", ["star"])).toBe("courier");
    expect(mobileAppIdFromName("Star", ["star"])).toBe("star-2");
    expect(mobileAppIdFromName("None", [])).toBe("none-2");
    expect(mobileAppIdFromName("!!!", [])).toBe("app");
  });
});

describe("names and labels", () => {
  it("shows the saved name, the id for an unknown app, and nothing for none", () => {
    expect(mobileAppName("hubs", apps)).toBe("Hubs");
    expect(mobileAppLabel("courier", apps)).toBe("Courier app");
    expect(mobileAppLabel("gone", apps)).toBe("gone app");
    expect(mobileAppLabel("none", apps)).toBeNull();
    expect(mobileAppLabel(undefined, apps)).toBeNull();
  });

  it("finds an app by id or name, with or without app, singular or plural", () => {
    expect(findMobileAppByText("hub", apps)?.id).toBe("hubs");
    expect(findMobileAppByText("Courier app", apps)?.id).toBe("courier");
    expect(findMobileAppByText("STAR", apps)?.id).toBe("star");
    expect(findMobileAppByText("other", apps)).toBeNull();
  });

  it("offers visible apps plus the story's own hidden app", () => {
    expect(pickableMobileApps(apps).map((app) => app.id)).toEqual(["star", "courier"]);
    expect(pickableMobileApps(apps, "hubs").map((app) => app.id)).toEqual(["star", "hubs", "courier"]);
  });
});

describe("saving a list", () => {
  it("falls back to the defaults for a stored value that is not a list", () => {
    expect(normalizeMobileApps(null)).toEqual(DEFAULT_MOBILE_APPS);
    expect(normalizeMobileApps([{ id: " x ", name: " X ", hidden: "yes" }, 3])).toEqual([{ id: "x", name: "X", hidden: false }]);
  });

  it("accepts the defaults and a hidden app", () => {
    expect(mobileAppsErrors(apps, ["star", "hubs"])).toEqual([]);
  });

  it.each([
    ["a removed saved app", [{ id: "star", name: "Star", hidden: false }], ["star", "hubs"]],
    ["a repeated id", [apps[0], { ...apps[0], name: "Other" }], []],
    ["a repeated name", [apps[0], { id: "x", name: "star", hidden: false }], []],
    ["an empty name", [{ id: "x", name: "", hidden: false }], []],
    ["the reserved id none", [{ id: "none", name: "None", hidden: false }], []],
  ])("refuses %s", (_label, list, saved) => {
    expect(mobileAppsErrors(list, saved).length).toBeGreaterThan(0);
  });
});

describe("story statuses", () => {
  const defaults = () => defaultStoryStatusCatalog();

  it("accepts the default list and a renamed status", () => {
    expect(storyStatusesErrors(defaults())).toEqual([]);
    const renamed = defaults().map((s) => (s.name === "Testing" ? { ...s, name: "QA" } : s));
    expect(storyStatusesErrors(renamed)).toEqual([]);
  });

  it.each([
    ["To Do renamed", defaults().map((s) => (s.name === "To Do" ? { ...s, name: "Open" } : s))],
    ["Discoped removed", defaults().filter((s) => s.name !== "Discoped")],
    ["a repeated name", [...defaults(), { ...defaults()[2] }]],
    ["an unknown behaviour", [...defaults(), { name: "X", behavesLike: "Nope", hiddenByDefault: false, excludedFromSchedule: false }]],
    ["an empty name", [...defaults(), { name: " ", behavesLike: "Testing", hiddenByDefault: false, excludedFromSchedule: false }]],
  ])("refuses %s", (_label, list) => {
    expect(storyStatusesErrors(list).length).toBeGreaterThan(0);
  });

  it("finds renames and removals against the saved names", () => {
    const saved = ["To Do", "Testing", "UAT"];
    const edits = [
      { name: "To Do", behavesLike: "To Do", hiddenByDefault: false, excludedFromSchedule: false, previousName: "To Do" },
      { name: "QA", behavesLike: "Testing", hiddenByDefault: false, excludedFromSchedule: false, previousName: "testing" },
      { name: "New", behavesLike: "In Progress", hiddenByDefault: false, excludedFromSchedule: false, previousName: null },
    ];
    expect(storyStatusRenames(edits, saved)).toEqual([{ from: "Testing", to: "QA" }]);
    expect(removedStoryStatuses(edits, saved)).toEqual(["UAT"]);
  });

  it("maps a stored behaviour to the built-in spelling and falls back to the defaults", () => {
    expect(normalizeStoryStatuses([{ name: " QA ", behavesLike: "testing", hiddenByDefault: 1, excludedFromSchedule: false }])).toEqual([
      { name: "QA", behavesLike: "Testing", hiddenByDefault: false, excludedFromSchedule: false },
    ]);
    expect(normalizeStoryStatuses(undefined)).toEqual(defaultStoryStatusCatalog());
  });
});
