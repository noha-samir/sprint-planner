import { afterEach, describe, expect, it } from "vitest";
import { defaultStoryStatusCatalog, setStoryStatusCatalog } from "@/lib/scheduler/taskStatus";
import { deliveryStatusForParent, isParentReleasedStatus, normalizeStatus, outcomeForStatus } from "./statuses";

describe("Delivery statuses follow the saved status list", () => {
  afterEach(() => setStoryStatusCatalog(null));

  it("keeps today's results with the default list", () => {
    setStoryStatusCatalog(defaultStoryStatusCatalog());
    expect(deliveryStatusForParent("Testing")).toBe("in-progress");
    expect(deliveryStatusForParent("Released")).toBe("fully-released");
    expect(deliveryStatusForParent("Blocked")).toBe("blocked");
    expect(normalizeStatus("  In Progress ")).toBe("in progress");
  });

  it("counts an added status as the built-in status it behaves like", () => {
    setStoryStatusCatalog([
      ...defaultStoryStatusCatalog(),
      { name: "QA", behavesLike: "Testing", hiddenByDefault: false, excludedFromSchedule: false },
      { name: "Live", behavesLike: "Released", hiddenByDefault: false, excludedFromSchedule: false },
    ]);
    expect(deliveryStatusForParent("QA")).toBe("in-progress");
    expect(deliveryStatusForParent("live")).toBe("fully-released");
    expect(isParentReleasedStatus("Live")).toBe(true);
    expect(outcomeForStatus("Live")).toBe("shipped");
  });

  it("leaves statuses outside the list unchanged", () => {
    expect(deliveryStatusForParent("Something Else")).toBe("other");
    expect(normalizeStatus(null)).toBe("");
  });
});
