/**
 * Layout for the Vacations month calendar: one colour per person, and each day-off range drawn
 * as one connected bar per week row, stacked in lanes so bars never overlap.
 */

/**
 * Person colours, pale: [bar background, bar text, accent (bar edge and the dot in the list)]. Distinct for up to 16
 * people, then they repeat.
 */
export const VACATION_PERSON_COLORS: ReadonlyArray<readonly [string, string, string]> = [
  ["#dbeafe", "#1e3a8a", "#3b82f6"],
  ["#fce7f3", "#831843", "#ec4899"],
  ["#d1fae5", "#064e3b", "#10b981"],
  ["#fef3c7", "#78350f", "#f59e0b"],
  ["#ede9fe", "#4c1d95", "#8b5cf6"],
  ["#cffafe", "#164e63", "#06b6d4"],
  ["#fee2e2", "#7f1d1d", "#ef4444"],
  ["#ecfccb", "#365314", "#84cc16"],
  ["#f3e8ff", "#581c87", "#a855f7"],
  ["#ccfbf1", "#134e4a", "#14b8a6"],
  ["#ffedd5", "#7c2d12", "#f97316"],
  ["#e0e7ff", "#312e81", "#6366f1"],
  ["#ffe4e6", "#881337", "#f43f5e"],
  ["#dcfce7", "#14532d", "#22c55e"],
  ["#fef9c3", "#713f12", "#eab308"],
  ["#e2e8f0", "#1e293b", "#64748b"],
];

/** Colour for the person at this position in the squad list (sorted by name). */
export const vacationColorAt = (index: number): readonly [string, string, string] =>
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
