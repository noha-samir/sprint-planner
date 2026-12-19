/**
 * Squad icons. A super admin picks one from SQUAD_ICON_CHOICES (Access Control → Add or Edit squad);
 * each icon belongs to one squad only. Squads without one show the group avatar.
 */

/** A themed group of icons in the picker. */
export type SquadIconGroup = { label: string; icons: ReadonlyArray<{ icon: string; name: string }> };

/** The icons a super admin picks from, in themed groups (shown as rows in the picker). */
export const SQUAD_ICON_GROUPS: readonly SquadIconGroup[] = [
  {
    label: "Ideas",
    icons: [
      { icon: "💡", name: "New idea" },
      { icon: "🧠", name: "Thinking" },
      { icon: "🚀", name: "Launch" },
      { icon: "🔬", name: "Research" },
    ],
  },
  {
    label: "Money",
    icons: [
      { icon: "💰", name: "Money" },
      { icon: "💳", name: "Payments" },
      { icon: "💵", name: "Cash" },
      { icon: "🏦", name: "Bank" },
    ],
  },
  {
    label: "Growth",
    icons: [
      { icon: "📈", name: "Growth" },
      { icon: "🌱", name: "Growing" },
      { icon: "🌳", name: "Tree" },
      { icon: "🎯", name: "Target" },
    ],
  },
  {
    label: "Delivery",
    icons: [
      { icon: "🛵", name: "Scooter" },
      { icon: "🚚", name: "Truck" },
      { icon: "📦", name: "Shipment" },
      { icon: "🗺️", name: "Route" },
    ],
  },
  {
    label: "Building",
    icons: [
      { icon: "🧩", name: "Puzzle" },
      { icon: "⚙️", name: "Engine" },
      { icon: "🔌", name: "Integration" },
      { icon: "🤝", name: "Partners" },
    ],
  },
  {
    label: "Reach",
    icons: [
      { icon: "📊", name: "Data" },
      { icon: "🌍", name: "Ecosystem" },
      { icon: "🛡️", name: "Security" },
      { icon: "🧭", name: "Compass" },
    ],
  },
];

/** The fixed set a super admin picks from (every icon of SQUAD_ICON_GROUPS, in order). */
export const SQUAD_ICON_CHOICES: readonly string[] = SQUAD_ICON_GROUPS.flatMap((group) => group.icons.map((item) => item.icon));

/** The short name of an icon (for hover text and screen readers); the icon itself when it is not a choice. */
export const squadIconName = (icon: string): string =>
  SQUAD_ICON_GROUPS.flatMap((group) => group.icons).find((item) => item.icon === icon)?.name ?? icon;

/** Shown for a squad with no icon picked: a group avatar (not one of the choices, so any number of squads can show it). */
export const SQUAD_GROUP_AVATAR = "👥";

const choiceSet = new Set<string>(SQUAD_ICON_CHOICES);

/** True when the value is one of the icons a super admin can pick. */
export const isSquadIconChoice = (value: unknown): value is string => typeof value === "string" && choiceSet.has(value);

/** A saved icon, or null when the value is missing or not one of the choices. */
export const savedSquadIconOrNull = (value: unknown): string | null => (isSquadIconChoice(value) ? value : null);

const normalizeSquadId = (squadId: string | null | undefined): string => (squadId ?? "").trim().toLowerCase();

/** Emoji for a squad: the icon a super admin picked, else the group avatar. */
export const getSquadIcon = (
  squadId: string | null | undefined,
  savedIcons: Record<string, string | null | undefined> = {},
): string => {
  const target = normalizeSquadId(squadId);
  const saved = Object.entries(savedIcons).find(([id]) => normalizeSquadId(id) === target)?.[1];
  return isSquadIconChoice(saved) ? saved : SQUAD_GROUP_AVATAR;
};

/**
 * The first icon two squads would share after a save, with both squad names; null when every icon is unique.
 * A squad whose icon is not given keeps its previous icon.
 */
export const findSharedSquadIcon = (
  next: Array<{ id: string; name: string; icon?: string | null }>,
  previous: Array<{ id: string; icon?: string | null }>,
): { icon: string; names: [string, string] } | null => {
  const previousById = new Map(previous.map((squad) => [squad.id, squad.icon ?? null]));
  const ownerByIcon = new Map<string, string>();
  for (const squad of next) {
    const icon = squad.icon === undefined ? previousById.get(squad.id) ?? null : squad.icon;
    if (!icon) continue;
    const owner = ownerByIcon.get(icon);
    if (owner !== undefined) return { icon, names: [owner, squad.name] };
    ownerByIcon.set(icon, squad.name);
  }
  return null;
};
