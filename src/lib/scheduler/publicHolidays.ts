/**
 * Add a public holiday (yyyy-MM-dd). The same list comes back when the date is empty or already stored.
 * @param holidays - Current public holidays.
 * @param date - Day to add.
 */
export const withExtraHoliday = (holidays: string[], date: string): string[] => {
  const day = date.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || holidays.includes(day)) return holidays;
  return [...holidays, day].sort();
};

/**
 * Remove one public holiday. Other dates stay in order.
 * @param holidays - Current public holidays.
 * @param date - Day to remove.
 */
export const withoutExtraHoliday = (holidays: string[], date: string): string[] =>
  holidays.filter((item) => item !== date);
