"use client";

/** Browser cache of the shared board settings: loaded once per page, refreshed after a save. */
import { useEffect, useSyncExternalStore } from "react";
import { setStoryStatusCatalog } from "@/lib/scheduler/taskStatus";
import { BOARD_SETTINGS_DEFAULTS, type BoardSettings, type MobileApp, type StoryStatusEdit } from "./boardSettings";

type State = { settings: BoardSettings | null; error: string | null };

let state: State = { settings: null, error: null };
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

const setState = (next: State) => {
  // The status rules (phase, schedule, filters) follow the saved status list.
  if (next.settings && next.settings !== state.settings) setStoryStatusCatalog(next.settings.storyStatuses);
  state = next;
  listeners.forEach((listener) => listener());
};

const readError = async (response: Response, fallback: string): Promise<string> => {
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  return body?.error?.trim() || fallback;
};

/** Load the board settings once (or again with `force`). */
export const loadBoardSettings = (force = false): Promise<void> => {
  if (inflight) return inflight;
  if (state.settings && !force) return Promise.resolve();
  inflight = (async () => {
    try {
      const response = await fetch("/api/settings/board", { cache: "no-store" });
      if (!response.ok) {
        setState({ settings: state.settings, error: await readError(response, "Could not load the board settings.") });
        return;
      }
      setState({ settings: (await response.json()) as BoardSettings, error: null });
    } catch {
      setState({ settings: state.settings, error: "Could not load the board settings." });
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

/** The saved board settings (null until loaded) and the last load error. */
export const useBoardSettingsState = (): State => {
  const current = useSyncExternalStore(subscribe, () => state, () => state);
  useEffect(() => {
    void loadBoardSettings();
  }, []);
  return current;
};

/** The board settings to use now: the saved ones, or the defaults until they load. */
export const useBoardSettings = (): BoardSettings => useBoardSettingsState().settings ?? BOARD_SETTINGS_DEFAULTS;

/**
 * Save part of the board settings (super admin); the part left out keeps its saved value.
 * @returns An error message, or null when saved, and how many stories a status rename changed.
 */
export const saveBoardSettings = async (change: {
  mobileApps?: MobileApp[];
  storyStatuses?: StoryStatusEdit[];
}): Promise<{ error: string | null; storiesRenamed: number }> => {
  const response = await fetch("/api/settings/board", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(change),
  });
  if (!response.ok) return { error: await readError(response, "Could not save the board settings."), storiesRenamed: 0 };
  const body = (await response.json()) as { settings: BoardSettings; storiesRenamed: number };
  setState({ settings: body.settings, error: null });
  return { error: null, storiesRenamed: body.storiesRenamed };
};
