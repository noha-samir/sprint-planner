/**
 * Squad icons. A super admin picks one from SQUAD_ICON_CHOICES (Access Control → Add or Edit squad);
 * each icon belongs to one squad only. Squads without one show the group avatar.
 */

/** The fixed set a super admin picks from. */
export const SQUAD_ICON_CHOICES = [
  "🧩", "🚀", "🛠️", "📦", "⚡", "🧠", "🌊", "🎯",
  "🔥", "🌟", "🦊", "🐙", "🦉", "🐝", "🌵", "🍀",
  "🎨", "🔭", "🧭", "🛰️", "🏔️", "⚙️", "💎", "🎲",
] as const;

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
