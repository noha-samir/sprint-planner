/** Squad ids built from the squad's name (e.g. "Payment App" → `payment-app`). Fixed once the squad is created. */

const MAX_BASE_LENGTH = 60;

/**
 * The id part a squad name gives: lower case, runs of anything but a–z / 0–9 turned into one "-",
 * no "-" at either end, at most 60 characters. Empty when the name has no a–z or 0–9 at all.
 * The migration `20261214130000_squad_ids_from_names` uses the same rule in SQL.
 * @param name - Squad name.
 */
export const squadIdBaseFromName = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_BASE_LENGTH)
    .replace(/^-+|-+$/g, "");

/**
 * A new squad's id: the name's id part, with "-2", "-3", … when that id is taken.
 * A name without letters or digits falls back to the lowest free `squad-N`.
 * @param name - The new squad's name.
 * @param takenIds - Ids of every existing squad (hidden ones included).
 */
export const squadIdFromName = (name: string, takenIds: readonly string[]): string => {
  const taken = new Set(takenIds.map((id) => id.trim().toLowerCase()));
  const base = squadIdBaseFromName(name);
  if (!base) {
    let number = 1;
    while (taken.has(`squad-${number}`)) number += 1;
    return `squad-${number}`;
  }
  let candidate = base;
  let suffix = 1;
  while (taken.has(candidate)) {
    suffix += 1;
    candidate = `${base}-${suffix}`;
  }
  return candidate;
};
