/** Runs a Jira pull or push over many stories: progress banner, one board update, save, and the summary. */
import {
  appendSummaryGroups,
  buildBulkSummaryResult,
  bulkPullHasActionErrors,
  bulkSyncHasActionErrors,
  emphasizeMessage,
  formatBulkPullSummaryModel,
  formatBulkSyncSummaryModel,
  isActionFailureMessage,
  withDiscoverWarning,
  withoutLegacyNeedsPushTag,
  withStoryLinks,
  type BulkSummaryResult,
  type BulkPullTaskResult,
  type BulkSyncTaskResult,
} from "@/lib/tracker/shared";
import { savePlannerAfterJiraSync } from "@/lib/planner/flushPlannerState";
import { mapWithConcurrency } from "@/lib/async/mapWithConcurrency";
import { peopleFromResources } from "@/lib/planner/resourceIdentity";
import type { Resource, Task } from "@/lib/scheduler/types";
import type { TransitionHoursValues } from "@/lib/settings/jiraHoursRules";
import { usePlannerSaveStore } from "@/store/usePlannerSaveStore";
import { usePlannerStore } from "@/store/usePlannerStore";
import { useJiraSyncStore } from "@/store/useJiraSyncStore";
import { JIRA_PULL_CONCURRENCY, JIRA_SYNC_CONCURRENCY, jiraSyncSaveFailureMessage, storyLabelForSync } from "./helpers";
import { fetchWithOneRetry, jiraRequestFailureMessage, readJsonBody } from "./jiraRequests";

/** The summary with each listed story linked to its Jira ticket (clickable in the banner). */
const linkSummaryStories = (result: BulkSummaryResult, tasks: readonly Task[]): BulkSummaryResult => ({
  ...result,
  model: withStoryLinks(
    result.model,
    tasks.map((task) => ({ label: storyLabelForSync(task), link: task.storyLink })),
  ),
});

/**
 * Pull stories from Jira one by one, apply patches, save the planner, and show the result banner.
 * Shared by Pull from Jira and the push dialog's "Pull first".
 * @param squadId - Active squad (sent as x-squad-id).
 * @param tasksToPull - Stories with a Jira link that are not Discoped.
 * @param resources - Squad roster on screen (sent so Jira names map to planner people).
 * @param options.skippedCount - Selected rows left out of the pull (summary only).
 * @param options.discoverWarning - Extra warning from EM discovery.
 * @param options.headlinePrefix - Line shown before the pull headline.
 * @param options.forceSave - Save even when no story pulled (e.g. stories were just imported).
 * @param options.addedTaskIds - Stories just imported from Jira (kept if the save has to merge with another save).
 * Side effects: updates tasks (adds Needs push when status came from subtasks) and saves planner state.
 */
export const runJiraPullForTasks = async (
  squadId: string,
  tasksToPull: Task[],
  resources: Resource[],
  options: {
    skippedCount: number;
    discoverWarning?: string | null;
    headlinePrefix?: string;
    forceSave?: boolean;
    addedTaskIds?: string[];
  },
) => {
  const sync = useJiraSyncStore.getState();
  sync.start({
    mode: "pull",
    tasks: tasksToPull.map((task) => ({ taskId: task.id, storyName: storyLabelForSync(task) })),
  });

  const results: BulkPullTaskResult[] = [];
  const pulledPatches: Array<{ id: string; patch: Partial<Task> }> = [];
  const removedIds: string[] = [];
  let synced = 0;
  let failed = 0;
  const plannerPeople = peopleFromResources(resources);

  await mapWithConcurrency(tasksToPull, JIRA_PULL_CONCURRENCY, async (task) => {
    sync.markRunning(task.id);
    try {
      const response = await fetchWithOneRetry(() =>
        fetch(`/api/tracker/stories/${encodeURIComponent(task.id)}/pull`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-squad-id": squadId,
          },
          body: JSON.stringify({ task, plannerPeople }),
        }),
      );
      const body = await readJsonBody<{
        error: string;
        patch: Partial<Task>;
        jira: Task["jira"];
        warnings: string[];
        statusFromChildren: BulkPullTaskResult["statusFromChildren"];
        otherSquad?: string;
      }>(response);
      if (!response.ok) {
        failed += 1;
        const error = body.error ?? jiraRequestFailureMessage("Pull", response.status);
        sync.markDone({ taskId: task.id, ok: false, error });
        results.push({
          taskId: task.id,
          storyName: storyLabelForSync(task),
          ok: false,
          error,
        });
        return;
      }
      synced += 1;
      if (body.otherSquad) {
        // Jira gives the story to another squad: it leaves this board (removed below, soft delete on save).
        removedIds.push(task.id);
        sync.markDone({ taskId: task.id, ok: true });
        results.push({ taskId: task.id, storyName: storyLabelForSync(task), ok: true, otherSquad: body.otherSquad });
        return;
      }
      if (body.patch) {
        // Hours / assignees / status changes light Need remark; jira meta alone does not.
        // A child-driven status shows "Needs push" through jira.syncedFields, so the legacy tag is dropped.
        const currentTags = usePlannerStore.getState().tasks.find((item) => item.id === task.id)?.tags;
        const cleanedTags = withoutLegacyNeedsPushTag(currentTags);
        const patch: Partial<Task> =
          cleanedTags !== currentTags ? { ...body.patch, tags: cleanedTags } : body.patch;
        pulledPatches.push({ id: task.id, patch });
      }
      sync.markDone({ taskId: task.id, ok: true });
      results.push({
        taskId: task.id,
        storyName: storyLabelForSync(task),
        ok: true,
        patch: body.patch,
        jira: body.jira,
        warnings: body.warnings,
        statusFromChildren: body.statusFromChildren,
      });
    } catch {
      failed += 1;
      const error = jiraRequestFailureMessage("Pull");
      sync.markDone({ taskId: task.id, ok: false, error });
      results.push({
        taskId: task.id,
        storyName: storyLabelForSync(task),
        ok: false,
        error,
      });
    }
  });

  // One board recalculation for the whole pull instead of one per story.
  usePlannerStore.getState().applyTaskPatches(pulledPatches);
  for (const id of removedIds) usePlannerStore.getState().removeTask(id);

  const pullPayload = { results, synced, failed, skipped: options.skippedCount };
  const summaryResult = linkSummaryStories(
    withDiscoverWarning(formatBulkPullSummaryModel(pullPayload), options.discoverWarning, options.headlinePrefix),
    tasksToPull,
  );
  if (synced > 0 || options.forceSave) {
    sync.setPhase("saving");
    const pulledIds = results.filter((row) => row.ok && !row.otherSquad).map((row) => row.taskId);
    const saveResult = await savePlannerAfterJiraSync(squadId, [...pulledIds, ...(options.addedTaskIds ?? [])]);
    if (saveResult !== "saved") {
      if (saveResult === "conflict") usePlannerSaveStore.getState().markConflict();
      const failedModel = appendSummaryGroups(summaryResult.model, [
        {
          severity: "error",
          segments: emphasizeMessage(jiraSyncSaveFailureMessage(saveResult, "pull results")),
          stories: [],
        },
      ]);
      const failedSummary = buildBulkSummaryResult(failedModel);
      sync.finish({
        summary: failedSummary.text,
        summaryModel: failedSummary.model,
        isError: true,
      });
      return;
    }
  }
  const hasActionErrors = bulkPullHasActionErrors(pullPayload);
  const hasSoftWarnings =
    Boolean(options.discoverWarning) ||
    results.some(
      (row) =>
        Boolean(row.statusFromChildren) ||
        Boolean(row.otherSquad) ||
        (row.warnings ?? []).some((message) => !isActionFailureMessage(message)),
    );
  sync.finish({
    summary: summaryResult.text,
    summaryModel: summaryResult.model,
    isError: hasActionErrors,
    isWarning: !hasActionErrors && hasSoftWarnings,
  });
};

/**
 * Push stories to Jira one by one, apply the returned Jira meta, save the planner, and show the result banner.
 * Runs after the remote-change check and the confirm / conflict dialog.
 * @param squadId - Active squad (sent as x-squad-id).
 * @param eligibleTasks - Stories with a Jira link that are not Discoped.
 * @param skippedCount - Selected stories left out of the push (summary only).
 * @param hoursByTask - J-1: hours typed in the Push hours dialog, by task id (issue key → field → hours).
 * Side effects: updates tasks and saves planner state.
 */
export const runJiraPushForTasks = async (
  squadId: string,
  eligibleTasks: Task[],
  skippedCount: number,
  hoursByTask: Record<string, TransitionHoursValues> = {},
) => {
  const sync = useJiraSyncStore.getState();
  sync.start({
    mode: "push",
    tasks: eligibleTasks.map((task) => ({ taskId: task.id, storyName: storyLabelForSync(task) })),
  });

  const results: BulkSyncTaskResult[] = [];
  const pushedPatches: Array<{ id: string; patch: Partial<Task> }> = [];
  let synced = 0;
  let failed = 0;

  await mapWithConcurrency(eligibleTasks, JIRA_SYNC_CONCURRENCY, async (task) => {
    sync.markRunning(task.id);
    try {
      const response = await fetch(`/api/tracker/stories/${encodeURIComponent(task.id)}/push`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-squad-id": squadId,
        },
        body: JSON.stringify(hoursByTask[task.id] ? { task, transitionHours: hoursByTask[task.id] } : { task }),
      });
      const body = await readJsonBody<{
        error: string;
        jira: Task["jira"];
        warnings: string[];
        errors: string[];
        statusFromChildren: BulkSyncTaskResult["statusFromChildren"];
      }>(response);
      if (!response.ok) {
        failed += 1;
        const error = body.error ?? jiraRequestFailureMessage("Push", response.status);
        sync.markDone({ taskId: task.id, ok: false, error });
        results.push({
          taskId: task.id,
          storyName: storyLabelForSync(task),
          ok: false,
          error,
        });
        return;
      }
      synced += 1;
      if (body.jira || body.statusFromChildren) {
        const latestTags = usePlannerStore.getState().tasks.find((item) => item.id === task.id)?.tags;
        const tags = withoutLegacyNeedsPushTag(latestTags);
        pushedPatches.push({
          id: task.id,
          patch: {
            ...(body.jira ? { jira: body.jira } : {}),
            ...(body.statusFromChildren ? { status: body.statusFromChildren.to } : {}),
            ...(tags !== latestTags ? { tags } : {}),
          },
        });
      }
      sync.markDone({ taskId: task.id, ok: true });
      results.push({
        taskId: task.id,
        storyName: storyLabelForSync(task),
        ok: true,
        jira: body.jira,
        warnings: body.warnings,
        errors: body.errors,
        statusFromChildren: body.statusFromChildren,
      });
    } catch {
      failed += 1;
      const error = jiraRequestFailureMessage("Push");
      sync.markDone({ taskId: task.id, ok: false, error });
      results.push({
        taskId: task.id,
        storyName: storyLabelForSync(task),
        ok: false,
        error,
      });
    }
  });

  // One board recalculation for the whole push instead of one per story.
  usePlannerStore.getState().applyTaskPatches(pushedPatches);

  const summaryResult = linkSummaryStories(
    formatBulkSyncSummaryModel({
      results,
      synced,
      failed,
      skipped: skippedCount,
    }),
    eligibleTasks,
  );
  const syncPayload = {
    results,
    synced,
    failed,
    skipped: skippedCount,
  };
  if (synced > 0) {
    sync.setPhase("saving");
    const pushedIds = results.filter((row) => row.ok).map((row) => row.taskId);
    const saveResult = await savePlannerAfterJiraSync(squadId, pushedIds);
    if (saveResult !== "saved") {
      if (saveResult === "conflict") usePlannerSaveStore.getState().markConflict();
      const failedModel = appendSummaryGroups(summaryResult.model, [
        {
          severity: "error",
          segments: emphasizeMessage(jiraSyncSaveFailureMessage(saveResult, "changes")),
          stories: [],
        },
      ]);
      const failedSummary = buildBulkSummaryResult(failedModel);
      sync.finish({
        summary: failedSummary.text,
        summaryModel: failedSummary.model,
        isError: true,
      });
      return;
    }
  }
  sync.finish({
    summary: summaryResult.text,
    summaryModel: summaryResult.model,
    isError: bulkSyncHasActionErrors(syncPayload),
    isWarning:
      !bulkSyncHasActionErrors(syncPayload) &&
      results.some((row) =>
        (row.warnings ?? []).some((message) => !isActionFailureMessage(message)),
      ),
  });
};
