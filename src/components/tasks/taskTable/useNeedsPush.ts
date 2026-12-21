/** Dashboard "Needs push": planner edits Jira does not have yet, the toolbar hint, and the leave-page warning. */
import { useEffect, useMemo, useRef } from "react";
import { listJiraPendingChanges, type JiraPendingChange } from "@/lib/tracker/shared";
import type { Task } from "@/lib/scheduler/types";
import { pendingChangesSignature, storyDisplayName } from "./helpers";

/**
 * Pending Jira changes per story, and a browser warning on leaving when stories were edited this session.
 * @param tasks - Stories on the board.
 * @param isEditor - Only editors get the leave-page warning.
 * @param needsPushFilterActive - The "needs push" filter is on (changes the hint's last lines).
 */
export const useNeedsPush = (tasks: Task[], isEditor: boolean, needsPushFilterActive: boolean) => {
  const pendingJiraChangesById = useMemo(() => {
    const byId = new Map<string, JiraPendingChange[]>();
    for (const task of tasks) {
      const changes = listJiraPendingChanges(task);
      if (changes.length > 0) byId.set(task.id, changes);
    }
    return byId;
  }, [tasks]);

  const needsPushCount = pendingJiraChangesById.size;
  const needsPushToolbarHint = useMemo(() => {
    if (needsPushCount === 0) return "";
    const names = tasks
      .filter((task) => pendingJiraChangesById.has(task.id))
      .slice(0, 6)
      .map((task) => `• ${storyDisplayName(task)} (${pendingJiraChangesById.get(task.id)?.length ?? 0} changes)`);
    const more = needsPushCount > names.length ? [`• …and ${needsPushCount - names.length} more`] : [];
    const noun = needsPushCount === 1 ? "story was" : "stories were";
    return [
      `Filter — ${needsPushCount} ${noun} edited in the planner since the last Jira sync; Jira still shows the old values:`,
      ...names,
      ...more,
      needsPushFilterActive
        ? "Click again to turn this off and restore the default filters."
        : "Click to show only these stories. Other filters open to All. This does not push anything.",
      "To push: select the stories, then Actions → Push to Jira.",
    ].join("\n");
  }, [needsPushCount, tasks, pendingJiraChangesById, needsPushFilterActive]);

  // Pending changes per story the first time it was seen this session; leaving warns only about newer edits.
  const firstSeenPendingRef = useRef(new Map<string, string>());
  const latestPendingRef = useRef(pendingJiraChangesById);
  useEffect(() => {
    latestPendingRef.current = pendingJiraChangesById;
    const seen = firstSeenPendingRef.current;
    for (const task of tasks) {
      if (!seen.has(task.id)) seen.set(task.id, pendingChangesSignature(pendingJiraChangesById.get(task.id)));
    }
  }, [tasks, pendingJiraChangesById]);

  useEffect(() => {
    if (!isEditor) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      const seen = firstSeenPendingRef.current;
      const editedThisSession = [...latestPendingRef.current].some(
        ([taskId, changes]) => seen.get(taskId) !== pendingChangesSignature(changes),
      );
      if (!editedThisSession) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isEditor]);

  return { pendingJiraChangesById, needsPushCount, needsPushToolbarHint };
};
