/**
 * Layout for the Vacations month calendar: one colour per person, and each day-off range drawn
 * as one connected bar per week row, stacked in lanes so bars never overlap.
 */

/** Person colours: [bar background, bar text]. Distinct for up to 16 people, then they repeat. */
export const VACATION_PERSON_COLORS: ReadonlyArray<readonly [string, string]> = [
  ["#2563eb", "#ffffff"],
  ["#db2777", "#ffffff"],
  ["#059669", "#ffffff"],
  ["#d97706", "#ffffff"],
  ["#7c3aed", "#ffffff"],
  ["#0891b2", "#ffffff"],
  ["#dc2626", "#ffffff"],
  ["#65a30d", "#ffffff"],
  ["#9333ea", "#ffffff"],
  ["#0d9488", "#ffffff"],
  ["#ea580c", "#ffffff"],
  ["#4f46e5", "#ffffff"],
  ["#be185d", "#ffffff"],
  ["#15803d", "#ffffff"],
  ["#b45309", "#ffffff"],
  ["#475569", "#ffffff"],
];

/** Colour for the person at this position in the squad list (sorted by name). */
export const vacationColorAt = (index: number): readonly [string, string] =>
  VACATION_PERSON_COLORS[((index % VACATION_PERSON_COLORS.length) + VACATION_PERSON_COLORS.length) % VACATION_PERSON_COLORS.length];

export type VacationBarInput = { personId: string; startDate: string; endDate: string };

export type VacationBar = {
  personId: string;
  /** First and last column in the week (0 = Sunday … 6 = Saturday). */
  startCol: number;
  endCol: number;
  /** Row inside the week; bars in different lanes never overlap. */
  lane: number;
  /** False when the range carries on from the previous week or into the next one (square edge). */
  startsHere: boolean;
  endsHere: boolean;
};

/**
 * Bars for one week row. `weekDayKeys` are the 7 yyyy-MM-dd keys of the row (Sunday first).
 * Ranges are cut to the week; longer bars get the lower lanes, then earlier ones.
 */
export const layoutWeekBars = (weekDayKeys: string[], ranges: VacationBarInput[]): VacationBar[] => {
  const first = weekDayKeys[0];
  const last = weekDayKeys[weekDayKeys.length - 1];
  if (!first || !last) return [];
  const pieces = ranges
    .filter((range) => range.startDate <= last && range.endDate >= first && range.startDate <= range.endDate)
    .map((range) => {
      const startKey = range.startDate < first ? first : range.startDate;
      const endKey = range.endDate > last ? last : range.endDate;
      return {
        personId: range.personId,
        startCol: weekDayKeys.indexOf(startKey),
        endCol: weekDayKeys.indexOf(endKey),
        startsHere: range.startDate >= first,
        endsHere: range.endDate <= last,
      };
    })
    .filter((piece) => piece.startCol >= 0 && piece.endCol >= piece.startCol)
    .sort(
      (a, b) =>
        b.endCol - b.startCol - (a.endCol - a.startCol) ||
        a.startCol - b.startCol ||
        a.personId.localeCompare(b.personId),
    );

  const bars: VacationBar[] = [];
  const placed: Array<Array<[number, number]>> = [];
  for (const piece of pieces) {
    let lane = 0;
    while (placed[lane]?.some(([start, end]) => piece.startCol <= end && piece.endCol >= start)) lane += 1;
    (placed[lane] ??= []).push([piece.startCol, piece.endCol]);
    bars.push({ ...piece, lane });
  }
  return bars.sort((a, b) => a.lane - b.lane || a.startCol - b.startCol);
};
