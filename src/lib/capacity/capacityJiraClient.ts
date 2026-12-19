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
/** Squad and sprint pairs read again automatically because the saved read was older than the sprint. */
const staleRead = new Set<string>();
/** Refreshes started per squad: a load that began before a refresh must not overwrite its newer result. */
const refreshCount = new Map<string, number>();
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
  refreshCount.set(squadId, (refreshCount.get(squadId) ?? 0) + 1);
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
 * True when the saved read is from before the sprint started (Start New Sprint since): it may hold the old sprint.
 * @param sprintStart - The sprint's start date (yyyy-MM-dd).
 */
export const isReadBeforeSprint = (fetchedAt: string, sprintStart: string | null | undefined): boolean => {
  if (!sprintStart) return false;
  const start = new Date(`${sprintStart}T00:00:00`).getTime();
  const read = Date.parse(fetchedAt);
  return Number.isFinite(start) && Number.isFinite(read) && read < start;
};

/** Read Jira once by itself when nothing was ever read, or the saved read is older than the sprint. */
const readAgainIfNeeded = (squadId: string, body: CapacityJiraBody, sprintStart: string | null | undefined) => {
  if (!body.hours) {
    if (autoRead.has(squadId)) return;
    autoRead.add(squadId);
    void refreshCapacityJiraFromJira(squadId);
    return;
  }
  const key = `${squadId}\0${sprintStart ?? ""}`;
  if (!isReadBeforeSprint(body.hours.fetchedAt, sprintStart) || staleRead.has(key)) return;
  staleRead.add(key);
  void refreshCapacityJiraFromJira(squadId);
};

/**
 * Load the saved hours for a squad (GET), once per tab unless forced. Reads Jira once by itself when nothing was ever
 * read, or when the saved read is from before the sprint started.
 * @param force - Load again even when cached.
 * @param sprintStart - The open sprint's start date (yyyy-MM-dd).
 */
export const loadCapacityJira = (squadId: string, force = false, sprintStart?: string | null): Promise<void> => {
  const cached = states.get(squadId)?.body;
  if (!force && cached) {
    readAgainIfNeeded(squadId, cached, sprintStart);
    return Promise.resolve();
  }
  const pending = loading.get(squadId);
  if (pending) return pending;
  const refreshesBefore = refreshCount.get(squadId) ?? 0;
  const promise = (async () => {
    try {
      const response = await fetch("/api/capacity/jira-hours", { headers: { "x-squad-id": squadId }, cache: "no-store" });
      // A refresh started meanwhile: its result is newer than this saved read.
      if ((refreshCount.get(squadId) ?? 0) !== refreshesBefore) return;
      if (!response.ok) {
        setState(squadId, { error: await readError(response, "Could not load the Jira hours.") });
        return;
      }
      const body = (await response.json()) as CapacityJiraBody;
      if ((refreshCount.get(squadId) ?? 0) !== refreshesBefore) return;
      setState(squadId, { body, error: null });
      readAgainIfNeeded(squadId, body, sprintStart);
    } catch {
      setState(squadId, { error: "Could not load the Jira hours." });
    } finally {
      loading.delete(squadId);
    }
  })();
  loading.set(squadId, promise);
  return promise;
};
