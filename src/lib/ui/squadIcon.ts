/**
 * Squad icons. A super admin picks one from SQUAD_ICON_CHOICES (Access Control → Edit squad);
 * each icon belongs to one squad only. Squads without a saved icon get an automatic one.
 */

/** The fixed set a super admin picks from. */
export const SQUAD_ICON_CHOICES = [
  "🧩", "🚀", "🛠️", "📦", "⚡", "🧠", "🌊", "🎯",
  "🔥", "🌟", "🦊", "🐙", "🦉", "🐝", "🌵", "🍀",
  "🎨", "🔭", "🧭", "🛰️", "🏔️", "⚙️", "💎", "🎲",
] as const;

/** The first eight are the automatic icons, kept as they were so unsaved squads look the same. */
const automaticIcons: readonly string[] = SQUAD_ICON_CHOICES.slice(0, 8);

const choiceSet = new Set<string>(SQUAD_ICON_CHOICES);

/** True when the value is one of the icons a super admin can pick. */
export const isSquadIconChoice = (value: unknown): value is string => typeof value === "string" && choiceSet.has(value);

/** A saved icon, or null when the value is missing or not one of the choices. */
export const savedSquadIconOrNull = (value: unknown): string | null => (isSquadIconChoice(value) ? value : null);

const hashString = (value: string): number => {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(index);
    hash |= 0;
  }
  return Math.abs(hash);
};

const normalizeSquadId = (squadId: string | null | undefined): string => (squadId ?? "").trim().toLowerCase();

const resolveIconIndex = (targetId: string, allSquadIds: string[], icons: readonly string[]): number => {
  const normalizedIds = allSquadIds
    .map((id) => normalizeSquadId(id))
    .filter((id, index, source) => Boolean(id) && source.indexOf(id) === index)
    .sort();
  const used = new Set<number>();
  for (const id of normalizedIds) {
    const base = hashString(id) % icons.length;
    let slot = base;
    let tries = 0;
    while (used.has(slot) && tries < icons.length) {
      slot = (slot + 1) % icons.length;
      tries += 1;
    }
    if (!used.has(slot)) used.add(slot);
    if (id === targetId) return slot;
  }
  return hashString(targetId) % icons.length;
};

/**
 * Emoji for a squad: its saved icon, else an automatic one from a hash of its id.
 * When all squad ids are given, squads get different automatic icons where possible,
 * and icons other squads saved are not used for automatic ones.
 */
export const getSquadIcon = (
  squadId: string | null | undefined,
  allSquadIds: string[] = [],
  savedIcons: Record<string, string | null | undefined> = {},
): string => {
  const normalizedTarget = normalizeSquadId(squadId);
  if (!normalizedTarget) return "🧩";
  const saved = Object.entries(savedIcons).find(([id]) => normalizeSquadId(id) === normalizedTarget)?.[1];
  if (isSquadIconChoice(saved)) return saved;
  const taken = new Set(Object.values(savedIcons).filter(isSquadIconChoice));
  const free = automaticIcons.filter((icon) => !taken.has(icon));
  const icons = free.length > 0 ? free : automaticIcons;
  const unsavedIds = (allSquadIds.length > 0 ? allSquadIds : [normalizedTarget]).filter((id) => {
    const icon = Object.entries(savedIcons).find(([savedId]) => normalizeSquadId(savedId) === normalizeSquadId(id))?.[1];
    return !isSquadIconChoice(icon);
  });
  return icons[resolveIconIndex(normalizedTarget, unsavedIds.length > 0 ? unsavedIds : [normalizedTarget], icons)];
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
