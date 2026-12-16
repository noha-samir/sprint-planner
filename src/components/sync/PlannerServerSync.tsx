"use client";

import { loadBoardSettings } from "@/lib/settings/boardSettingsClient";
import { useSession } from "next-auth/react";
import { useEffect, useMemo, useRef } from "react";
import { sessionCapabilities } from "@/lib/access/control";
import { flushPlannerStateToServer } from "@/lib/planner/flushPlannerState";
import { clearPlannerServerReady, markPlannerServerReady } from "@/lib/planner/plannerServerReady";
import { shouldSkipIncomingPlannerSnapshot } from "@/store/replanMerge";
import { useJiraSyncStore } from "@/store/useJiraSyncStore";
import { usePlannerSaveStore } from "@/store/usePlannerSaveStore";
import { usePlannerStore } from "@/store/usePlannerStore";
import { takeSignInSquad } from "@/lib/authz/signInSquad";

/** How often read-only tabs check the server board. */
const READ_ONLY_POLL_MS = 30_000;
/** Read-only tabs take the full board at least this often, even when the version looks unchanged. */
const FULL_REFRESH_MS = 5 * 60_000;

const taskIds = (tasks: unknown): Set<string> => {
  if (!Array.isArray(tasks)) return new Set();
  const ids = new Set<string>();
  for (const task of tasks) {
    if (task && typeof task === "object" && typeof (task as { id?: unknown }).id === "string") {
      const id = (task as { id: string }).id.trim();
      if (id) ids.add(id);
    }
  }
  return ids;
};

/** True when both boards have stories and none of the ids match, so this is another squad's board. */
const localBoardIsAnotherSquad = (localTasks: unknown, incomingTasks: unknown): boolean => {
  const localIds = taskIds(localTasks);
  const incomingIds = taskIds(incomingTasks);
  if (localIds.size === 0 || incomingIds.size === 0) return false;
  for (const id of localIds) {
    if (incomingIds.has(id)) return false;
  }
  return true;
};

const applyServerPlannerPayload = async (
  data: {
    tasks: unknown;
    resources: unknown;
    config: unknown;
    plannerMeta?: unknown;
    timelineStartDate?: string | null;
    updatedAt?: string | null;
  },
  activeSquadId: string | null,
  options?: { canWrite?: boolean },
) => {
  if (data.config == null || !Array.isArray(data.tasks) || !Array.isArray(data.resources)) {
    return false;
  }

  const planner = usePlannerStore.getState();
  const localMutationAt = planner.lastLocalMutationAt;
  const serverUpdatedAt = typeof data.updatedAt === "string" ? data.updatedAt : null;
  if (
    shouldSkipIncomingPlannerSnapshot({
      incomingUpdatedAt: serverUpdatedAt,
      localMutationAt,
      knownServerUpdatedAt: planner.lastServerUpdatedAt,
    })
  ) {
    if (!options?.canWrite || !localMutationAt) return true;
    // Don't race a long Jira pull/push with an opportunistic save.
    if (useJiraSyncStore.getState().active) return true;
    if ((await flushPlannerStateToServer(activeSquadId)) === "conflict") {
      usePlannerSaveStore.getState().markConflict();
    }
    return true;
  }

  usePlannerStore.getState().hydrateFromServer({
    tasks: data.tasks,
    resources: data.resources,
    config: data.config as never,
    plannerMeta: (data.plannerMeta as never) ?? undefined,
    timelineStartDate: data.timelineStartDate ?? null,
    serverUpdatedAt,
  });
  return true;
};

/** Keeps the planner store in step with the server board: loads it, saves edits, and polls on read-only tabs. Renders nothing. */
export function PlannerServerSync() {
  const { data: session, status } = useSession();
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const switchingSquadRef = useRef(false);
  const initializedSquadRef = useRef<string | null>(null);
  const hasHydrated = usePlannerStore((state) => state.hasHydrated);
  const activeSquadId = usePlannerStore((state) => state.activeSquadId);

  const role = session?.user?.role;
  const squadId = session?.user?.squadId ?? null;
  const canWrite = Boolean(sessionCapabilities(session, activeSquadId)?.canWrite);

  useEffect(() => {
    if (status !== "authenticated" || !hasHydrated) return;
    // Right after sign-in, the squad picked there wins over the one remembered from the last visit.
    const picked = takeSignInSquad();
    if (picked && role === "super_admin" && squadId && activeSquadId !== squadId) {
      usePlannerStore.getState().setActiveSquadId(squadId);
      return;
    }
    if (squadId && activeSquadId !== squadId && role !== "super_admin") {
      usePlannerStore.getState().setActiveSquadId(squadId);
      return;
    }
    if (!activeSquadId && squadId) {
      usePlannerStore.getState().setActiveSquadId(squadId);
    }
  }, [status, hasHydrated, activeSquadId, squadId, role]);

  const squadHeaders = useMemo((): Record<string, string> => {
    if (!activeSquadId) return {};
    return { "x-squad-id": activeSquadId };
  }, [activeSquadId]);

  useEffect(() => {
    if (status !== "authenticated") return;
    if (!hasHydrated) return;
    if (!canWrite) return;

    const controller = new AbortController();
    const squadAtStart = activeSquadId;
    const previousSquad = initializedSquadRef.current;
    const squadChanged = previousSquad !== activeSquadId;
    const replacingSquad = squadChanged && previousSquad !== null;
    const boardAlreadyOpen =
      Boolean(squadAtStart) &&
      usePlannerStore.getState().boardSquadId === squadAtStart &&
      previousSquad !== null &&
      previousSquad !== squadAtStart;
    if (boardAlreadyOpen) {
      initializedSquadRef.current = squadAtStart ?? null;
      markPlannerServerReady(squadAtStart);
      return;
    }
    if (squadChanged) clearPlannerServerReady();
    void (async () => {
      if (squadChanged) {
        switchingSquadRef.current = true;
        initializedSquadRef.current = activeSquadId ?? null;
      }
      try {
        // Status rules follow the saved status list, so load it with the board (it is cached after the first time).
        const boardSettingsReady = loadBoardSettings();
        const response = await fetch("/api/board", {
          cache: "no-store",
          headers: squadHeaders,
          signal: controller.signal,
        });
        await boardSettingsReady;
        if (controller.signal.aborted) return;
        if (!response.ok) {
          if (replacingSquad) {
            initializedSquadRef.current = previousSquad;
            usePlannerStore.getState().setActiveSquadId(previousSquad);
            usePlannerSaveStore.getState().markError("Could not load that squad");
          }
          return;
        }
        if (usePlannerStore.getState().activeSquadId !== squadAtStart) return;
        const data = await response.json();
        if (controller.signal.aborted) return;
        const planner = usePlannerStore.getState();
        const boardMismatch = planner.boardSquadId != null && planner.boardSquadId !== squadAtStart;
        const foreignBoard = localBoardIsAnotherSquad(planner.tasks, data.tasks);
        const mustReplace = replacingSquad || boardMismatch || foreignBoard;
        if (data.config == null && Array.isArray(data.tasks) && Array.isArray(data.resources)) {
          const hasLocalData = planner.tasks.length > 0 || planner.resources.length > 0;
          if (mustReplace || !hasLocalData) {
            usePlannerStore.getState().hydrateEmptySquad();
            usePlannerStore.getState().markPlannerSyncedToServer(null);
            if (squadAtStart) usePlannerStore.getState().setBoardSquadId(squadAtStart);
          }
          switchingSquadRef.current = false;
          return;
        }
        if (mustReplace) {
          usePlannerStore.getState().replaceWithServerSnapshot({
            tasks: data.tasks,
            resources: data.resources,
            config: data.config,
            plannerMeta: data.plannerMeta,
            timelineStartDate: data.timelineStartDate ?? null,
            serverUpdatedAt: typeof data.updatedAt === "string" ? data.updatedAt : null,
          });
          if (squadAtStart) usePlannerStore.getState().setBoardSquadId(squadAtStart);
        } else {
          await applyServerPlannerPayload(data, activeSquadId, { canWrite: true });
          const after = usePlannerStore.getState();
          if (squadAtStart && after.boardSquadId !== squadAtStart && !localBoardIsAnotherSquad(after.tasks, data.tasks)) {
            after.setBoardSquadId(squadAtStart);
          }
        }
        switchingSquadRef.current = false;
      } catch {
        if (!controller.signal.aborted) {
          switchingSquadRef.current = false;
        }
      } finally {
        if (!controller.signal.aborted && usePlannerStore.getState().activeSquadId === squadAtStart) {
          markPlannerServerReady(squadAtStart);
        }
      }
    })();

    return () => controller.abort();
  }, [status, canWrite, hasHydrated, activeSquadId, squadHeaders]);

  useEffect(() => {
    if (!canWrite) return;
    if (!hasHydrated) return;

    const clearDebounce = () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
        debounceRef.current = undefined;
      }
    };

    const flushToServer = async () => {
      if (useJiraSyncStore.getState().active) return;
      const planner = usePlannerStore.getState();
      // Skip if another sync already cleared the dirty flag (or hydrate won).
      if (!planner.lastLocalMutationAt) return;
      if (planner.boardSquadId && planner.boardSquadId !== planner.activeSquadId) return;
      const saveStore = usePlannerSaveStore.getState();
      saveStore.markSaving();
      const result = await flushPlannerStateToServer(activeSquadId);
      if (useJiraSyncStore.getState().active) {
        // Jira sync took over while we were saving — drop the save chip.
        saveStore.clear();
        return;
      }
      if (result === "saved") {
        saveStore.markSaved();
      } else if (result === "conflict") {
        saveStore.markConflict();
      } else {
        saveStore.markError("Could not save planner");
      }
    };

    const scheduleFlush = () => {
      if (useJiraSyncStore.getState().active) {
        clearDebounce();
        return;
      }
      clearDebounce();
      debounceRef.current = setTimeout(() => {
        void flushToServer();
      }, 900);
    };

    const unsubPlanner = usePlannerStore.subscribe((state, prevState) => {
      if (switchingSquadRef.current) {
        clearDebounce();
        return;
      }
      if (useJiraSyncStore.getState().active) {
        clearDebounce();
        return;
      }
      // Only persist real editor mutations — not hydrate / post-save store updates.
      if (!state.lastLocalMutationAt) return;
      if (state.lastLocalMutationAt === prevState.lastLocalMutationAt) return;
      scheduleFlush();
    });

    const unsubJira = useJiraSyncStore.subscribe((state, prevState) => {
      if (state.active && !prevState.active) {
        clearDebounce();
        const saveStatus = usePlannerSaveStore.getState().status;
        if (saveStatus === "saving" || saveStatus === "saved") {
          usePlannerSaveStore.getState().clear();
        }
        return;
      }
      if (!state.active && prevState.active && usePlannerStore.getState().lastLocalMutationAt) {
        scheduleFlush();
      }
    });

    const onPageHide = () => {
      clearDebounce();
      if (useJiraSyncStore.getState().active) return;
      if (usePlannerStore.getState().lastLocalMutationAt) {
        void flushToServer();
      }
    };
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("beforeunload", onPageHide);
    return () => {
      unsubPlanner();
      unsubJira();
      clearDebounce();
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("beforeunload", onPageHide);
    };
  }, [canWrite, hasHydrated, activeSquadId]);

  useEffect(() => {
    if (canWrite) return;
    if (status !== "authenticated") return;
    const controller = new AbortController();
    // Last board version received; sent back so an unchanged board costs a 304 instead of the full board.
    let etag: string | null = null;
    let lastFullAt = 0;
    const tick = async () => {
      // Hidden tabs do not poll; they refresh as soon as they are shown again.
      if (document.visibilityState === "hidden") return;
      try {
        // Safety net: take the full board at least every few minutes even if the version looks unchanged.
        const conditional = etag && Date.now() - lastFullAt < FULL_REFRESH_MS;
        const response = await fetch("/api/board", {
          cache: "no-store",
          headers: conditional ? { ...squadHeaders, "If-None-Match": etag! } : squadHeaders,
          signal: controller.signal,
        });
        if (response.status === 304 || !response.ok || controller.signal.aborted) return;
        etag = response.headers.get("ETag");
        lastFullAt = Date.now();
        const data = await response.json();
        await loadBoardSettings();
        if (controller.signal.aborted) return;
        if (data.config == null && Array.isArray(data.tasks) && Array.isArray(data.resources)) {
          const local = usePlannerStore.getState();
          const hasLocalData = local.tasks.length > 0 || local.resources.length > 0;
          if (!hasLocalData) {
            usePlannerStore.getState().hydrateEmptySquad();
          }
          return;
        }
        await applyServerPlannerPayload(data, activeSquadId, { canWrite: false });
      } catch {
        /* ignore */
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void tick();
    };
    void tick();
    const id = setInterval(tick, READ_ONLY_POLL_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      controller.abort();
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [canWrite, status, activeSquadId, squadHeaders]);

  return null;
}
