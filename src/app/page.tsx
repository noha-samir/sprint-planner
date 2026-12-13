"use client";

/** Dashboard page: the sprint task table and the Start New Sprint action. */
import { useEffect, useState } from "react";
import { fetchSharedSprintSettings } from "@/lib/planner/sharedSprintSettingsClient";
import { format } from "date-fns";
import { useSession } from "next-auth/react";
import { StartNewSprintModal } from "@/components/tasks/StartNewSprintModal";
import { TaskTable } from "@/components/tasks/TaskTable";
import { sessionCapabilities } from "@/lib/access/control";
import { daysPastSprintWindowEnd, getSprintWindowEnd, parseCalendarDate } from "@/lib/scheduler/calendar";
import { listBoardOpenSprints } from "@/lib/tracker/shared";
import { usePlannerStore } from "@/store/usePlannerStore";
import { flushPlannerStateToServer } from "@/lib/planner/flushPlannerState";

function SprintWindowSummary() {
  const hasHydrated = usePlannerStore((state) => state.hasHydrated);
  const config = usePlannerStore((state) => state.config);
  const tasks = usePlannerStore((state) => state.tasks);
  if (!hasHydrated) {
    return <span className="dashboard-sprint-window">Sprint window</span>;
  }
  const openSprints = listBoardOpenSprints(tasks);
  const sprintName = openSprints[0]?.jiraSprintName;
  const alsoOpen = openSprints.slice(1).map((sprint) => sprint.jiraSprintName);
  return (
    <span
      className="dashboard-sprint-window"
      title={alsoOpen.length > 0 ? `Also open: ${alsoOpen.join(", ")}` : undefined}
    >
      {sprintName ? (
        <>
          <span className="font-semibold">{sprintName}</span>
          <span className="dashboard-sprint-window-sep" aria-hidden>
            ·
          </span>
        </>
      ) : null}
      Sprint start {format(parseCalendarDate(config.sprintStartDate), "EEE dd MMM, yyyy")}
      <span className="dashboard-sprint-window-sep" aria-hidden>
        ·
      </span>
      Window ends {format(getSprintWindowEnd(config), "EEE dd MMM, yyyy")}
    </span>
  );
}

const SPRINT_ENDED_RECHECK_MS = 60_000;

/**
 * Days since the current sprint window ended, re-checked every minute so a tab left open overnight updates.
 * @returns 0 until the planner store has hydrated or while the sprint is still running.
 */
function useDaysPastSprintEnd(): number {
  const hasHydrated = usePlannerStore((state) => state.hasHydrated);
  const config = usePlannerStore((state) => state.config);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), SPRINT_ENDED_RECHECK_MS);
    return () => window.clearInterval(timer);
  }, []);
  return hasHydrated ? daysPastSprintWindowEnd(config, now) : 0;
}

function NewSprintButton() {
  const { data: session } = useSession();
  const startNewSprint = usePlannerStore((state) => state.startNewSprint);
  const tasks = usePlannerStore((state) => state.tasks);
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);
  const daysPastSprintEnd = useDaysPastSprintEnd();
  const [modalOpen, setModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const canManageSprintLifecycle =
    sessionCapabilities(session, activeSquadId)?.canManageSprintLifecycle ?? false;
  if (!canManageSprintLifecycle) {
    return null;
  }

  const nextSprintStories = tasks.filter((task) => !!task.carryToNextSprint).length;
  const sprintEnded = daysPastSprintEnd > 0;
  const sprintEndedLabel = daysPastSprintEnd === 1 ? "yesterday" : `${daysPastSprintEnd} days ago`;

  return (
    <>
      {sprintEnded ? (
        <span
          className="sprint-ended-reminder"
          role="status"
          title={`The sprint window ended ${sprintEndedLabel}.\nClick "Start New Sprint" to save this sprint to History and plan the next one.`}
        >
          <span className="sprint-ended-reminder-dot" aria-hidden />
          Sprint ended {sprintEndedLabel} — time to start a new one
        </span>
      ) : null}
      <button
        className={`btn-danger disabled:opacity-50${sprintEnded ? " sprint-start-due" : ""}`}
        disabled={busy}
        title="Close this sprint and roll unfinished stories into a new one"
        onClick={() => setModalOpen(true)}
      >
        Start New Sprint
      </button>
      <StartNewSprintModal
        open={modalOpen}
        tasks={tasks}
        totalStories={tasks.length}
        nextSprintStories={nextSprintStories}
        busy={busy}
        onClose={() => {
          if (!busy) {
            setModalOpen(false);
          }
        }}
        onConfirm={(sprintStartDate, carryRemainingByTaskId, { normalSprint, sprintEndDate }) => {
          void (async () => {
            setBusy(true);
            try {
              // The new sprint takes the shared hours, workday start, length and holidays.
              const sharedSettings = await fetchSharedSprintSettings();
              if (!sharedSettings) {
                throw new Error("Could not load the shared sprint settings. The live board was left unchanged.");
              }
              // Save pending edits first, so the new sprint starts from the board everyone sees.
              const flushed = await flushPlannerStateToServer(usePlannerStore.getState().activeSquadId);
              if (flushed === "conflict") {
                throw new Error("Someone else saved this board just now. Reload the board, then start the new sprint again.");
              }
              await startNewSprint({
                sprintStartDate,
                carryRemainingByTaskId,
                normalSprint,
                sprintEndDate,
                sharedSettings,
              });
              setModalOpen(false);
            } catch (error) {
              window.alert(
                error instanceof Error
                  ? error.message
                  : "Could not archive the current sprint to History. The live board was left unchanged.",
              );
            } finally {
              setBusy(false);
            }
          })();
        }}
      />
    </>
  );
}

/** Dashboard with the sprint window, the New Sprint button and the task table. */
export default function Home() {
  return (
    <main className="mx-auto flex h-full min-h-0 w-full min-w-0 max-w-full flex-1 flex-col gap-2 overflow-hidden md:gap-3">
      <div className="flex shrink-0 items-center gap-3">
        <div className="min-w-0">
          <h1 className="section-title">Dashboard</h1>
          <p className="mt-0.5 text-sm text-slate-500">Plan sprint tasks with parallel scheduling.</p>
        </div>
        <div className="dashboard-sprint-actions">
          <SprintWindowSummary />
          <NewSprintButton />
        </div>
      </div>
      <section className="page-card flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden p-2 md:p-3">
        <TaskTable />
      </section>
    </main>
  );
}
