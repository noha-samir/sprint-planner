type ReadySquadId = string | null;

let readySquadId: ReadySquadId | undefined;
const listeners = new Set<() => void>();

const notify = () => {
  for (const listener of listeners) listener();
};

/**
 * Squad whose planner fetch has finished, or undefined while that fetch is still running.
 * @returns The squad id, null when no squad is selected, or undefined when the fetch has not finished.
 */
export const getPlannerServerReadySquadId = (): ReadySquadId | undefined => readySquadId;

/**
 * Forget the ready mark so the dashboard waits for the next planner fetch.
 * Side effects: notifies subscribers.
 */
export const clearPlannerServerReady = (): void => {
  if (readySquadId === undefined) return;
  readySquadId = undefined;
  notify();
};

/**
 * Record that the planner fetch for this squad finished.
 * @param squadId - Squad the fetch was for. Null when no squad is selected.
 * Side effects: notifies subscribers.
 */
export const markPlannerServerReady = (squadId: ReadySquadId): void => {
  readySquadId = squadId;
  notify();
};

/**
 * Subscribe to ready-mark changes.
 * @param listener - Called after the mark is set or cleared.
 * @returns Unsubscribe function.
 */
export const subscribePlannerServerReady = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
