import { isActiveAccessUser } from "@/lib/access/activeAccessUser";

/**
 * Drop roster resources whose Access account was soft-deleted.
 * Names saved on tasks are not touched, so history keeps showing them.
 * @param resources - Resources of the open squad.
 * @param people - Roster people with their removed flag.
 * @returns Resources that can still be picked as assignees.
 */
export const filterAssignableResources = <T extends { name: string }>(
  resources: T[],
  people: Array<{ name: string; removed?: boolean }>,
): T[] => {
  const removedNames = new Set(
    people
      .filter((person) => !isActiveAccessUser({ deletedAt: person.removed ? "removed" : null }))
      .map((person) => person.name.trim().toLowerCase()),
  );
  if (removedNames.size === 0) return resources;
  return resources.filter((resource) => !removedNames.has(resource.name.trim().toLowerCase()));
};
