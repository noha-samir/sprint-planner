import { PERSON_TITLES, type PersonTitle } from "@/lib/access/personTitle";

/**
 * True when Access has both a title and a squad saved.
 * This is what moves someone out of Not tracked persons. It is not stored on its own.
 * @param title - Access title.
 * @param squadId - Access squad id.
 */
export const personIsTracked = (title: string | null | undefined, squadId: string | null | undefined) =>
  Boolean(title && squadId?.trim());

/**
 * Save stays off until both values are set and one of them differs from what is already stored.
 * @param title - Title currently chosen on the card.
 * @param squadId - Squad currently chosen on the card.
 * @param savedTitle - Title last saved.
 * @param savedSquadId - Squad last saved.
 */
export const placementCanSave = (
  title: string,
  squadId: string,
  savedTitle: string,
  savedSquadId: string,
) => Boolean(title && squadId && (title !== savedTitle || squadId !== savedSquadId));

/**
 * Every People card offers the same titles. The person's current role does not remove any.
 */
export const personPlacementTitleOptions = (): Array<{ value: PersonTitle; label: PersonTitle }> =>
  PERSON_TITLES.map((title) => ({ value: title, label: title }));

/**
 * Every People card offers the same squads. The person's current role does not remove any.
 * @param squads - Squads the viewer can assign.
 */
export const personPlacementSquadOptions = (squads: Array<{ id: string; name: string }>) =>
  squads.map((squad) => ({ value: squad.id, label: squad.name }));
