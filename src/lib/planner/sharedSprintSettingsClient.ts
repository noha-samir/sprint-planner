"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { SharedSprintSettings, SprintSettingsApplyMode } from "@/lib/scheduler/sharedSprintSettings";

type State = { settings: SharedSprintSettings | null; error: string | null };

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

/** Load the shared sprint settings once (or again with `force`). */
export const loadSharedSprintSettings = (force = false): Promise<void> => {
  if (inflight) return inflight;
  if (state.settings && !force) return Promise.resolve();
  inflight = (async () => {
    try {
      const response = await fetch("/api/sprint-settings", { cache: "no-store" });
      if (!response.ok) {
        setState({ settings: state.settings, error: await readError(response, "Could not load the sprint settings.") });
        return;
      }
      setState({ settings: (await response.json()) as SharedSprintSettings, error: null });
    } catch {
      setState({ settings: state.settings, error: "Could not load the sprint settings." });
    } finally {
      inflight = null;
    }
  })();
  return inflight;
};

/** Fresh shared settings from the server, or null when they could not be loaded. */
export const fetchSharedSprintSettings = async (): Promise<SharedSprintSettings | null> => {
  await loadSharedSprintSettings(true);
  return state.error ? null : state.settings;
};

/** The shared sprint settings (null until loaded) and the last load error. */
export const useSharedSprintSettings = (): State => {
  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => state,
  );
  useEffect(() => {
    void loadSharedSprintSettings();
  }, []);
  return current;
};

/**
 * Save the shared settings (super admin). Returns an error message, or null when saved.
 * With "now", every squad's current sprint changes on the server; reload the open board after.
 */
export const saveSharedSprintSettings = async (
  settings: SharedSprintSettings,
  apply: SprintSettingsApplyMode,
): Promise<string | null> => {
  const response = await fetch("/api/sprint-settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...settings, apply }),
  });
  if (!response.ok) return readError(response, "Could not save the sprint settings.");
  const body = (await response.json()) as { settings: SharedSprintSettings };
  setState({ settings: body.settings, error: null });
  return null;
};
