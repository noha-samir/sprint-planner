"use client";

/** Browser cache of the shared capacity settings: loaded once per page, refreshed after a save. */
import { useEffect, useSyncExternalStore } from "react";
import type { ReservedActivity } from "./activities";

export type CapacitySettings = { reservedActivities: ReservedActivity[] };

type State = { settings: CapacitySettings | null; error: string | null };

let state: State = { settings: null, error: null };
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

const setState = (next: State) => {
  state = next;
  listeners.forEach((listener) => listener());
};

const readError = async (response: Response, fallback: string): Promise<string> => {
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  return body?.error?.trim() || fallback;
};

/** Load the capacity settings once (or again with `force`). */
export const loadCapacitySettings = (force = false): Promise<void> => {
  if (inflight) return inflight;
  if (state.settings && !force) return Promise.resolve();
  inflight = (async () => {
    try {
      const response = await fetch("/api/settings/capacity", { cache: "no-store" });
      if (!response.ok) {
        setState({ settings: state.settings, error: await readError(response, "Could not load the reserved activities.") });
        return;
      }
      setState({ settings: (await response.json()) as CapacitySettings, error: null });
    } catch {
      setState({ settings: state.settings, error: "Could not load the reserved activities." });
    } finally {
      inflight = null;
    }
  })();
  return inflight;
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The saved capacity settings (null until loaded) and the last load error. */
export const useCapacitySettingsState = (): State => {
  const current = useSyncExternalStore(subscribe, () => state, () => state);
  useEffect(() => {
    void loadCapacitySettings();
  }, []);
  return current;
};

/**
 * Save the shared reserved activities (super admin).
 * @returns An error message, or null when saved.
 */
export const saveReservedActivities = async (reservedActivities: ReservedActivity[]): Promise<string | null> => {
  const response = await fetch("/api/settings/capacity", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reservedActivities }),
  });
  if (!response.ok) return readError(response, "Could not save the reserved activities.");
  setState({ settings: (await response.json()) as CapacitySettings, error: null });
  return null;
};
