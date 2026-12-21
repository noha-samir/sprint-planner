/** Dashboard pull banner: on open and every 3 hours, offer to pull stories Jira changed and add missing tickets. */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  PULL_SUGGEST_INTERVAL_MS,
  parseJiraIssueKey,
  storiesSafeToSuggestPull,
  tasksEligibleForPullSuggestion,
} from "@/lib/tracker/shared";
import { getPlannerServerReadySquadId, subscribePlannerServerReady } from "@/lib/planner/plannerServerReady";
import { usePlannerStore } from "@/store/usePlannerStore";
import { useJiraSyncStore } from "@/store/useJiraSyncStore";
import type { PullSuggestModel } from "./helpers";
import { checkRemoteJiraChanges, searchMissingJiraStories } from "./jiraRequests";
import { pullSuggestionAfterPull } from "./pullSuggestionAfterPull";

/**
 * The current pull suggestion (null when there is none) and a way to hide it. A squad switch clears it.
 * @param options.isEditor - Only editors get suggestions.
 * @param options.hasHydrated - The local board has loaded.
 * @param options.activeSquadId - Open squad.
 */
export const usePullSuggestion = ({
  isEditor,
  hasHydrated,
  activeSquadId,
}: {
  isEditor: boolean;
  hasHydrated: boolean;
  activeSquadId: string | null;
}) => {
  const [pullSuggest, setPullSuggest] = useState<PullSuggestModel | null>(null);
  const plannerReadySquadId = useSyncExternalStore(
    subscribePlannerServerReady,
    getPlannerServerReadySquadId,
    getPlannerServerReadySquadId,
  );
  const pullSuggestRequestRef = useRef(0);

  useEffect(() => {
    const clearPullNotice = () => {
      pullSuggestRequestRef.current += 1;
      setPullSuggest(null);
    };
    window.addEventListener("squad-switch-started", clearPullNotice);
    return () => window.removeEventListener("squad-switch-started", clearPullNotice);
  }, []);

  // When any pull finishes (Pull all, a selection, or the banner's own Pull), drop what it handled: stories pulled
  // without error and new tickets now on the board. A check that started before the pull is ignored.
  useEffect(
    () =>
      useJiraSyncStore.subscribe((state, previous) => {
        if (!previous.active || state.active || state.mode !== "pull") return;
        const pulled = new Set(state.tasks.filter((task) => task.status === "ok").map((task) => task.taskId));
        const boardKeys = new Set(
          usePlannerStore
            .getState()
            .tasks.map((task) => parseJiraIssueKey(task.storyLink))
            .filter((key): key is string => Boolean(key)),
        );
        pullSuggestRequestRef.current += 1;
        setPullSuggest((current) => pullSuggestionAfterPull(current, pulled, boardKeys));
      }),
    [],
  );

  /**
   * On dashboard open, and every 3 hours after that, offer to pull the stories Jira changed
   * and add tickets that are not on the board.
   */
  useEffect(() => {
    if (!isEditor || !hasHydrated || !activeSquadId) return;
    if (plannerReadySquadId !== activeSquadId) return;

    let cancelled = false;
    const run = async () => {
      if (useJiraSyncStore.getState().active || useJiraSyncStore.getState().preparing) return;
      const requestId = ++pullSuggestRequestRef.current;
      const squadId = activeSquadId;
      const board = usePlannerStore.getState().tasks;
      const candidates = tasksEligibleForPullSuggestion(board);
      const [remote, found] = await Promise.all([
        candidates.length > 0 ? checkRemoteJiraChanges(squadId, candidates) : Promise.resolve([]),
        searchMissingJiraStories(squadId),
      ]);
      if (cancelled || requestId !== pullSuggestRequestRef.current) return;
      if (usePlannerStore.getState().activeSquadId !== squadId) return;
      const latest = usePlannerStore.getState().tasks;
      const changed = remote ? storiesSafeToSuggestPull(latest, remote) : [];
      const newStories = found.stories.map((story) => ({ key: story.key, summary: story.summary }));
      if (changed.length === 0 && newStories.length === 0) {
        setPullSuggest(null);
        return;
      }
      setPullSuggest({ changed, newStories });
    };

    // The previous run's cleanup already cleared the suggestion.
    void run();
    const intervalId = window.setInterval(() => {
      void run();
    }, PULL_SUGGEST_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      setPullSuggest(null);
    };
  }, [isEditor, hasHydrated, activeSquadId, plannerReadySquadId]);

  /** Hide the pull banner until the next dashboard open or the next 3-hour check. */
  const dismissPullSuggestion = () => {
    pullSuggestRequestRef.current += 1;
    setPullSuggest(null);
  };

  return { pullSuggest, dismissPullSuggestion };
};
