import { describe, expect, it } from "vitest";
import {
  findSharedSquadIcon,
  getSquadIcon,
  isSquadIconChoice,
  SQUAD_GROUP_AVATAR,
  SQUAD_ICON_CHOICES,
  SQUAD_ICON_GROUPS,
  savedSquadIconOrNull,
  squadIconName,
} from "./squadIcon";

describe("squad icons", () => {
  it("offers a fixed set of unique icons", () => {
    expect(SQUAD_ICON_CHOICES.length).toBe(24);
    expect(new Set(SQUAD_ICON_CHOICES).size).toBe(24);
    expect(isSquadIconChoice("🚀")).toBe(true);
    expect(SQUAD_ICON_GROUPS.map((group) => group.icons.length)).toEqual([4, 4, 4, 4, 4, 4]);
    expect(squadIconName("🛵")).toBe("Scooter");
    expect(isSquadIconChoice("not-an-icon")).toBe(false);
    expect(savedSquadIconOrNull("x")).toBeNull();
  });

  it("uses the picked icon, else the group avatar", () => {
    expect(getSquadIcon("alpha", { alpha: "💡" })).toBe("💡");
    expect(getSquadIcon("beta", { alpha: "💡", beta: null })).toBe(SQUAD_GROUP_AVATAR);
    // An icon from an older set is no longer a choice: the squad shows the group avatar until a new one is picked.
    expect(getSquadIcon("delta", { delta: "🦊" })).toBe(SQUAD_GROUP_AVATAR);
    expect(getSquadIcon("gamma")).toBe(SQUAD_GROUP_AVATAR);
    expect(isSquadIconChoice(SQUAD_GROUP_AVATAR)).toBe(false);
  });

  it("finds an icon two squads would share, counting squads that keep their saved icon", () => {
    const previous = [
      { id: "a", icon: "🚀" },
      { id: "b", icon: null },
    ];
    expect(
      findSharedSquadIcon(
        [
          { id: "a", name: "Alpha" },
          { id: "b", name: "Beta", icon: "🚀" },
        ],
        previous,
      ),
    ).toEqual({ icon: "🚀", names: ["Alpha", "Beta"] });
    expect(
      findSharedSquadIcon(
        [
          { id: "a", name: "Alpha", icon: null },
          { id: "b", name: "Beta", icon: "🚀" },
        ],
        previous,
      ),
    ).toBeNull();
  });
});
