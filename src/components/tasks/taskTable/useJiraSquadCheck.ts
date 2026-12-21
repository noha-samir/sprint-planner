/**
 * Dashboard Squad check: on open and every 3 hours, stories Jira's Squad field gives to another squad leave this
 * board (soft delete on the next save). A Jira link typed or added later (row, Bulk add, Import) is checked too: when
 * Jira gives that story to another squad, the link is cleared from the row. A notice lists both.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PULL_SUGGEST_INTERVAL_MS } from "@/lib/tracker/shared";
import { getPlannerServerReadySquadId, subscribePlannerServerReady } from "@/lib/planner/plannerServerReady";
import {
  boardStoryJiraKeys,
  storiesInOtherSquads,
  SQUAD_CHECK_CHUNK,
  type OtherSquadStory,
} from "@/lib/planner/otherSquadStories";
import { usePlannerStore } from "@/store/usePlannerStore";
import { useJiraSyncStore } from "@/store/useJiraSyncStore";
import { checkStorySquads } from "./jiraRequests";

/**
 * Run the Squad check for editors and remove the stories Jira gives to another squad.
 * @param options.isEditor - Only editors run it (they are the ones whose board saves).
 * @param options.hasHydrated - The local board has loaded.
 * @param options.activeSquadId - Open squad.
 * @returns The stories the checks removed, the links they refused (empty when none), and a way to hide the notice.
 */
export const useJiraSquadCheck = ({
  isEditor,
  hasHydrated,
  activeSquadId,
}: {
  isEditor: boolean;
  hasHydrated: boolean;
  activeSquadId: string | null;
}) => {
  const [removedStories, setRemovedStories] = useState<OtherSquadStory[]>([]);
  const [refusedLinks, setRefusedLinks] = useState<OtherSquadStory[]>([]);
  // Keys already checked (or being checked) for the open squad; null until the board is ready.
  const knownKeysRef = useRef<Set<string> | null>(null);
  const plannerReadySquadId = useSyncExternalStore(
    subscribePlannerServerReady,
    getPlannerServerReadySquadId,
    getPlannerServerReadySquadId,
  );
  const requestRef = useRef(0);

  useEffect(() => {
    const clear = () => {
      requestRef.current += 1;
      knownKeysRef.current = null;
      setRemovedStories([]);
      setRefusedLinks([]);
    };
    window.addEventListener("squad-switch-started", clear);
    return () => window.removeEventListener("squad-switch-started", clear);
  }, []);

  useEffect(() => {
    if (!isEditor || !hasHydrated || !activeSquadId) return;
    if (plannerReadySquadId !== activeSquadId) return;

    let cancelled = false;
    const run = async () => {
      if (useJiraSyncStore.getState().active || useJiraSyncStore.getState().preparing) return;
      const requestId = ++requestRef.current;
      const squadId = activeSquadId;
      const keys = boardStoryJiraKeys(usePlannerStore.getState().tasks);
      knownKeysRef.current = new Set([...(knownKeysRef.current ?? []), ...keys]);
      const otherSquadByKey: Record<string, string | null> = {};
      for (let offset = 0; offset < keys.length; offset += SQUAD_CHECK_CHUNK) {
        const chunk = await checkStorySquads(squadId, keys.slice(offset, offset + SQUAD_CHECK_CHUNK));
        // A failed check removes nothing.
        if (!chunk) return;
        Object.assign(otherSquadByKey, chunk);
      }
      if (cancelled || requestId !== requestRef.current) return;
      const store = usePlannerStore.getState();
      if (store.activeSquadId !== squadId) return;
      const removed = storiesInOtherSquads(store.tasks, otherSquadByKey);
      if (removed.length === 0) return;
      for (const story of removed) usePlannerStore.getState().removeTask(story.taskId);
      setRemovedStories((previous) => [
        ...previous.filter((item) => !removed.some((story) => story.taskId === item.taskId)),
        ...removed,
      ]);
    };

    void run();
    const intervalId = window.setInterval(() => {
      void run();
    }, PULL_SUGGEST_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [isEditor, hasHydrated, activeSquadId, plannerReadySquadId]);

  // A Jira key that shows up after the check (typed link, Bulk add, Import) is checked once, a moment later.
  useEffect(() => {
    if (!isEditor || !hasHydrated || !activeSquadId) return;
    if (plannerReadySquadId !== activeSquadId) return;
    const squadId = activeSquadId;
    knownKeysRef.current = new Set([
      ...(knownKeysRef.current ?? []),
      ...boardStoryJiraKeys(usePlannerStore.getState().tasks),
    ]);
    let cancelled = false;
    let timer: number | undefined;
    const checkNewKeys = async () => {
      const known = knownKeysRef.current;
      if (!known) return;
      const fresh = boardStoryJiraKeys(usePlannerStore.getState().tasks)
        .filter((key) => !known.has(key))
        .slice(0, SQUAD_CHECK_CHUNK);
      if (fresh.length === 0) return;
      for (const key of fresh) known.add(key);
      const otherSquadByKey = await checkStorySquads(squadId, fresh);
      // A failed check is not retried on every change; the 3-hour check covers those keys.
      if (!otherSquadByKey || cancelled || usePlannerStore.getState().activeSquadId !== squadId) return;
      const refused = storiesInOtherSquads(usePlannerStore.getState().tasks, otherSquadByKey).filter((story) =>
        fresh.includes(story.key),
      );
      if (refused.length === 0) return;
      for (const story of refused) usePlannerStore.getState().updateTask(story.taskId, { storyLink: "" });
      setRefusedLinks((previous) => [...previous, ...refused]);
    };
    const unsubscribe = usePlannerStore.subscribe((state, previous) => {
      if (state.tasks === previous.tasks) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void checkNewKeys(), 1200);
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      unsubscribe();
    };
  }, [isEditor, hasHydrated, activeSquadId, plannerReadySquadId]);

  /** Hide the notice (the stories stay removed and the links stay cleared). */
  const dismissSquadNotice = () => {
    setRemovedStories([]);
    setRefusedLinks([]);
  };

  return { removedStories, refusedLinks, dismissSquadNotice };
};
