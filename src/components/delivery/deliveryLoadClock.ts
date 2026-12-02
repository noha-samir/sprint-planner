import type { DeliveryPreset } from "@/lib/integrations/jira/deliveryReport";

/** First guess for one flags-and-dates batch, before a batch has finished. */
export const DETAIL_BATCH_GUESS_MS = 6_000;

/**
 * First guess for the Jira search, before any ticket count is known.
 * Longer presets read more sprint history, so the guess is longer.
 *
 * @param preset - Selected period.
 * @param from - Custom range start, unused for named presets.
 * @param to - Custom range end, unused for named presets.
 * @returns Milliseconds to show as the first remaining estimate.
 */
export const listEstimateMs = (preset: DeliveryPreset, from: string, to: string): number => {
  if (preset === "last-month") return 40_000;
  if (preset === "last-3-months") return 55_000;
  if (preset === "last-6-months") return 75_000;
  if (preset === "last-year") return 90_000;
  const days = Math.round((Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / 86_400_000);
  if (!Number.isFinite(days) || days < 0) return 60_000;
  return Math.min(90_000, Math.max(25_000, Math.round((days / 180) * 75_000)));
};

/**
 * Clock text for the lock screen, as m:ss.
 *
 * @param ms - Elapsed milliseconds.
 * @returns Minutes and seconds.
 */
export const formatClock = (ms: number): string => {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
};

/**
 * Remaining text for the lock screen.
 *
 * @param ms - Remaining milliseconds.
 * @returns A short duration, such as 45s or 1m 05s.
 */
export const formatRemaining = (ms: number): string => {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) return `${seconds}s`;
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
};

export type DeliveryLoadDetail = {
  batchesDone: number;
  batchesTotal: number;
  batchMs: number;
};

/**
 * Remaining time for the lock screen.
 * The search uses a preset guess. Flags and dates use the average time of finished batches.
 *
 * @param elapsedMs - Time since Get report was clicked.
 * @param listGuessMs - Preset guess for the search.
 * @param detail - Batch progress once the ticket list has arrived. Null during the search.
 * @returns Remaining milliseconds, and whether the search has passed its first guess.
 */
export const deliveryRemaining = (
  elapsedMs: number,
  listGuessMs: number,
  detail: DeliveryLoadDetail | null,
): { remainingMs: number; listOverrun: boolean } => {
  if (detail) {
    const batchesLeft = Math.max(0, detail.batchesTotal - detail.batchesDone);
    return { remainingMs: Math.max(0, detail.batchMs * batchesLeft), listOverrun: false };
  }
  return {
    remainingMs: Math.max(0, listGuessMs - elapsedMs),
    listOverrun: elapsedMs >= listGuessMs,
  };
};
