/** Saving the shared reserved activities: cleaned, checked, then stored in one row. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readCapacitySettings, writeCapacitySettings } from "./capacitySettingsStore";

const db = vi.hoisted(() => ({
  prisma: { capacitySettings: { findUnique: vi.fn(), upsert: vi.fn() } },
}));

vi.mock("@/lib/db/prisma", () => ({ prisma: db.prisma }));

const row = (name: string) => ({
  id: name.toLowerCase(),
  name,
  group: "team",
  appliesTo: "all",
  when: "spread",
  notes: "",
  hours: { junior: { hours: 1, per: "sprint" }, senior: null, staff: null, engineeringManager: null },
});

beforeEach(() => vi.clearAllMocks());

describe("capacity settings store", () => {
  it("reads an empty list when nothing is saved", async () => {
    db.prisma.capacitySettings.findUnique.mockResolvedValue(null);
    expect(await readCapacitySettings()).toEqual({ reservedActivities: [] });
  });

  it("saves a cleaned list", async () => {
    const result = await writeCapacitySettings({ reservedActivities: [{ ...row("Talk"), name: " Talk " }] });
    expect(result.reservedActivities[0].name).toBe("Talk");
    expect(db.prisma.capacitySettings.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 1 }, update: { reservedActivities: result.reservedActivities } }),
    );
  });

  it("refuses a list with a repeated name", async () => {
    await expect(writeCapacitySettings({ reservedActivities: [row("Talk"), { ...row("Talk"), id: "b" }] })).rejects.toMatchObject({
      status: 400,
    });
    expect(db.prisma.capacitySettings.upsert).not.toHaveBeenCalled();
  });
});
