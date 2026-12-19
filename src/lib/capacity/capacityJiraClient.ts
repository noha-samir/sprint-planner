/**
 * Browser cache of each squad's open-sprint Jira hours (GET /api/capacity/jira-hours), shared by the Capacity page,
 * My People and the person dialog so they show the same numbers and read Jira only when asked.
 */
import type { JiraStoryKeys } from "@/lib/tracker/shared";
import type { LentHours } from "./squadCapacity";

export type CapacityJiraBody = {
  hours: {
    hoursByAccount: Record<string, number>;
    unassignedHours: number;
    subtaskCount: number;
    truncated: boolean;
    /** Stories whose hours Jira counted; null for reads saved before story keys were kept. */
    storyKeys?: JiraStoryKeys | null;
    fetchedAt: string;
  } | null;
  lent: Array<LentHours & { fetchedAt: string | null }>;
  warnings: string[];
};

export type CapacityJiraState = {
  squadId: string;
  body: CapacityJiraBody | null;
  error: string | null;
  refreshing: boolean;
};

const emptyState: CapacityJiraState = { squadId: "", body: null, error: null, refreshing: false };
const states = new Map<string, CapacityJiraState>();
const loading = new Map<string, Promise<void>>();
/** Squads read from Jira automatically once in this tab (first visit with nothing saved). */
const autoRead = new Set<string>();
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((listener) => listener());

const setState = (squadId: string, patch: Partial<CapacityJiraState>) => {
  const current = states.get(squadId) ?? { ...emptyState, squadId };
  states.set(squadId, { ...current, ...patch, squadId });
  emit();
};

const readError = async (response: Response, fallback: string) => {
  const body = (await response.json().catch(() => null)) as { error?: string } | null;
  return body?.error?.trim() || fallback;
};

/** Subscribe to changes of any squad's Jira hours. */
export const subscribeCapacityJira = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The cached state for a squad (a stable object until it changes). */
export const getCapacityJiraState = (squadId: string | null): CapacityJiraState =>
  (squadId ? states.get(squadId) : undefined) ?? emptyState;

/** Read fresh hours from Jira for a squad and save them (POST). */
export const refreshCapacityJiraFromJira = async (squadId: string): Promise<void> => {
  if (states.get(squadId)?.refreshing) return;
  setState(squadId, { refreshing: true, error: null });
  try {
    const response = await fetch("/api/capacity/jira-hours", { method: "POST", headers: { "x-squad-id": squadId } });
    if (!response.ok) {
      setState(squadId, { refreshing: false, error: await readError(response, "Could not read the open sprint from Jira.") });
      return;
    }
    setState(squadId, { refreshing: false, body: (await response.json()) as CapacityJiraBody, error: null });
  } catch {
    setState(squadId, { refreshing: false, error: "Could not read the open sprint from Jira." });
  }
};

/**
 * Load the saved hours for a squad (GET), once per tab unless forced. When nothing was ever read, read Jira once.
 * @param force - Load again even when cached.
 */
export const loadCapacityJira = (squadId: string, force = false): Promise<void> => {
  if (!force && states.get(squadId)?.body) return Promise.resolve();
  const pending = loading.get(squadId);
  if (pending) return pending;
  const promise = (async () => {
    try {
      const response = await fetch("/api/capacity/jira-hours", { headers: { "x-squad-id": squadId }, cache: "no-store" });
      if (!response.ok) {
        setState(squadId, { error: await readError(response, "Could not load the Jira hours.") });
        return;
      }
      const body = (await response.json()) as CapacityJiraBody;
      setState(squadId, { body, error: null });
      if (!body.hours && !autoRead.has(squadId)) {
        autoRead.add(squadId);
        void refreshCapacityJiraFromJira(squadId);
      }
    } catch {
      setState(squadId, { error: "Could not load the Jira hours." });
    } finally {
      loading.delete(squadId);
    }
  })();
  loading.set(squadId, promise);
  return promise;
};
