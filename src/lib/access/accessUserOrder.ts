import { PERSON_TITLES, personTitleOrNull } from "./personTitle";

const titleRank = (title: string | null | undefined): number => {
  const known = personTitleOrNull(title);
  if (!known) return PERSON_TITLES.length;
  const index = PERSON_TITLES.indexOf(known);
  return index < 0 ? PERSON_TITLES.length : index;
};

/**
 * Order Access users by title, then email.
 * @param left - User with a title and email.
 * @param right - User with a title and email.
 * @returns Negative when left comes first.
 */
export const compareUsersByTitle = (
  left: { title?: string | null; email: string },
  right: { title?: string | null; email: string },
): number => {
  const byTitle = titleRank(left.title) - titleRank(right.title);
  if (byTitle !== 0) return byTitle;
  return left.email.trim().toLowerCase().localeCompare(right.email.trim().toLowerCase());
};
