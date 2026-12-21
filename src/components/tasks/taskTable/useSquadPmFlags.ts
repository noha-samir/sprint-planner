/** Dashboard: the open squad's product managers and the "PM story" flag on linked stories (from Jira). */
import { useEffect, useMemo, useRef, useState } from "react";
import { parseJiraIssueKey } from "@/lib/tracker/shared";
import type { Task } from "@/lib/scheduler/types";
import { usePlannerStore } from "@/store/usePlannerStore";
import { PM_REFRESH_DEBOUNCE_MS } from "./helpers";

/**
 * Load the squad's PM names, and refresh each linked story's PM flag once per squad open (new links only,
 * after link edits settle).
 * @param activeSquadId - Open squad, or null.
 * @param tasks - Stories on the board.
 * @returns The squad's PM names and whether the squad has any PM set up.
 */
export const useSquadPmFlags = (activeSquadId: string | null, tasks: Task[]) => {
  const [squadPmNames, setSquadPmNames] = useState<string[]>([]);
  const [squadPmReady, setSquadPmReady] = useState(false);

  // No squad open: no PM names (reset during render, not in an effect).
  const [pmNamesSquadId, setPmNamesSquadId] = useState(activeSquadId);
  if (pmNamesSquadId !== activeSquadId) {
    setPmNamesSquadId(activeSquadId);
    if (!activeSquadId) {
      setSquadPmNames([]);
      setSquadPmReady(false);
    }
  }

  useEffect(() => {
    if (!activeSquadId) return;
    let cancelled = false;
    const loadSquadPms = async () => {
      try {
        const response = await fetch(`/api/squads/pms?squadId=${encodeURIComponent(activeSquadId)}`, {
          headers: { "x-squad-id": activeSquadId },
          cache: "no-store",
        });
        if (cancelled) return;
        if (!response.ok) {
          setSquadPmNames([]);
          setSquadPmReady(false);
          return;
        }
        const body = (await response.json()) as {
          pmNames?: string[];
          pmAccountIds?: string[];
        };
        const names = Array.isArray(body.pmNames) ? body.pmNames : [];
        const accountIds = Array.isArray(body.pmAccountIds) ? body.pmAccountIds : [];
        setSquadPmNames(names);
        setSquadPmReady(names.length > 0 || accountIds.length > 0);
      } catch {
        if (!cancelled) {
          setSquadPmNames([]);
          setSquadPmReady(false);
        }
      }
    };
    void loadSquadPms();
    return () => {
      cancelled = true;
    };
  }, [activeSquadId]);

  const issueKeyFingerprint = useMemo(
    () =>
      tasks
        .map((task) => parseJiraIssueKey(task.storyLink))
        .filter((key): key is string => Boolean(key))
        .sort()
        .join(","),
    [tasks],
  );

  // Jira keys whose PM flag was already refreshed for the open squad (all keys refresh once per squad open).
  const pmRefreshedRef = useRef<{ squadId: string | null; keys: Set<string> }>({ squadId: null, keys: new Set() });

  useEffect(() => {
    if (!activeSquadId || !issueKeyFingerprint) return;
    let cancelled = false;
    const refreshPmFlags = async () => {
      if (pmRefreshedRef.current.squadId !== activeSquadId) {
        pmRefreshedRef.current = { squadId: activeSquadId, keys: new Set() };
      }
      const refreshed = pmRefreshedRef.current.keys;
      // Only ask Jira about links that are new since the last refresh.
      const issueKeys = issueKeyFingerprint.split(",").filter((key) => key && !refreshed.has(key));
      if (issueKeys.length === 0) return;
      try {
        const response = await fetch("/api/squads/pms/story-flags", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-squad-id": activeSquadId,
          },
          body: JSON.stringify({ issueKeys }),
        });
        if (!response.ok || cancelled) return;
        const body = (await response.json()) as { flags?: Record<string, boolean> };
        const flags = body.flags ?? {};
        for (const key of issueKeys) refreshed.add(key);
        const { tasks: latest, applyTaskPatches } = usePlannerStore.getState();
        const patches: Array<{ id: string; patch: { isPmStory: boolean } }> = [];
        for (const task of latest) {
          const key = parseJiraIssueKey(task.storyLink);
          if (!key || !Object.prototype.hasOwnProperty.call(flags, key)) continue;
          const next = Boolean(flags[key]);
          if (Boolean(task.isPmStory) !== next) patches.push({ id: task.id, patch: { isPmStory: next } });
        }
        // One store update (one re-render, one autosave) instead of one per task.
        if (patches.length > 0) applyTaskPatches(patches);
      } catch {
        // Keep existing flags when Jira refresh is unavailable.
      }
    };
    // Wait until link edits settle so typing a link does not call Jira on every keystroke.
    const timer = setTimeout(() => void refreshPmFlags(), PM_REFRESH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeSquadId, issueKeyFingerprint]);

  return { squadPmNames, squadPmReady };
};
