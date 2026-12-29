/** Dashboard: the open squad's Updates log and the EM's "No" answers to "Make story Blocked?" (loaded from the app). */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  latestUpdateByTask,
  type StoryUpdateRow,
  type StoryUpdatesPayload,
} from "@/lib/storyUpdates/shared";

/** Reload the list when the tab comes back into view, at most this often. */
const REFRESH_ON_FOCUS_MS = 60_000;
/** How often "now" moves on for the "no update for N working days" warning (a tab left open overnight). */
const NOW_TICK_MS = 10 * 60_000;

const EMPTY: StoryUpdatesPayload = { updates: [], blockedAcks: {} };

/** Result of an add, delete or answer: ok, or the message to show. */
export type StoryUpdateResult = { ok: true } | { ok: false; error: string };

const readError = async (response: Response, fallback: string): Promise<string> => {
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  return body.error?.trim() || fallback;
};

/** What the Dashboard reads from the Updates log. */
export type StoryUpdatesState = {
  /** Story id → its updates, newest first. */
  updatesByTask: Map<string, StoryUpdateRow[]>;
  /** Story id → its latest update. */
  latestByTask: Map<string, StoryUpdateRow>;
  /** Story id → ISO time of its latest update (for the "Last update" sort). */
  lastUpdateAtByTask: Map<string, string>;
  /** Story id → blocked sub-task keys the EM already said No for. */
  blockedAcks: Record<string, string[]>;
  /** Today, for the warning; moves on every 10 minutes. */
  now: Date;
  addUpdate: (taskId: string, text: string) => Promise<StoryUpdateResult>;
  deleteUpdate: (id: string) => Promise<StoryUpdateResult>;
  answerBlockedNo: (taskId: string, subtaskKeys: string[]) => Promise<StoryUpdateResult>;
};

/**
 * Load the squad's updates when the squad opens (and again when the tab comes back after a minute), and keep the list
 * in step after each add, delete or answer.
 * @param squadId - Open squad, or null.
 */
export const useStoryUpdates = (squadId: string | null): StoryUpdatesState => {
  const [payload, setPayload] = useState<StoryUpdatesPayload>(EMPTY);
  const lastLoadRef = useRef(0);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), NOW_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  // Another squad: forget the old list (reset during render, not in an effect).
  const [payloadSquadId, setPayloadSquadId] = useState(squadId);
  if (payloadSquadId !== squadId) {
    setPayloadSquadId(squadId);
    setPayload(EMPTY);
  }

  useEffect(() => {
    if (!squadId) return;
    let cancelled = false;
    const load = async () => {
      lastLoadRef.current = Date.now();
      try {
        const response = await fetch("/api/board/story-updates", {
          headers: { "x-squad-id": squadId },
          cache: "no-store",
        });
        if (cancelled || !response.ok) return;
        const body = (await response.json()) as Partial<StoryUpdatesPayload>;
        if (cancelled) return;
        setPayload({
          updates: Array.isArray(body.updates) ? body.updates : [],
          blockedAcks: body.blockedAcks && typeof body.blockedAcks === "object" ? body.blockedAcks : {},
        });
      } catch {
        // Keep what we have; the next focus tries again.
      }
    };
    void load();
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - lastLoadRef.current > REFRESH_ON_FOCUS_MS) {
        void load();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [squadId]);

  const headers = useMemo(
    () => ({ "Content-Type": "application/json", "x-squad-id": squadId ?? "" }),
    [squadId],
  );

  const addUpdate = useCallback(
    async (taskId: string, text: string): Promise<StoryUpdateResult> => {
      if (!squadId) return { ok: false, error: "Open a squad first." };
      try {
        const response = await fetch("/api/board/story-updates", {
          method: "POST",
          headers,
          body: JSON.stringify({ taskId, text }),
        });
        if (!response.ok) return { ok: false, error: await readError(response, "Could not save the update.") };
        const { update } = (await response.json()) as { update: StoryUpdateRow };
        setPayload((current) => ({ ...current, updates: [update, ...current.updates] }));
        return { ok: true };
      } catch {
        return { ok: false, error: "Could not save the update." };
      }
    },
    [headers, squadId],
  );

  const deleteUpdate = useCallback(
    async (id: string): Promise<StoryUpdateResult> => {
      if (!squadId) return { ok: false, error: "Open a squad first." };
      try {
        const response = await fetch(`/api/board/story-updates/${encodeURIComponent(id)}`, {
          method: "DELETE",
          headers,
        });
        if (!response.ok && response.status !== 404) {
          return { ok: false, error: await readError(response, "Could not delete the update.") };
        }
        setPayload((current) => ({ ...current, updates: current.updates.filter((row) => row.id !== id) }));
        return { ok: true };
      } catch {
        return { ok: false, error: "Could not delete the update." };
      }
    },
    [headers, squadId],
  );

  const answerBlockedNo = useCallback(
    async (taskId: string, subtaskKeys: string[]): Promise<StoryUpdateResult> => {
      if (!squadId) return { ok: false, error: "Open a squad first." };
      try {
        const response = await fetch("/api/board/blocked-ack", {
          method: "PUT",
          headers,
          body: JSON.stringify({ taskId, subtaskKeys }),
        });
        if (!response.ok) return { ok: false, error: await readError(response, "Could not save the answer.") };
        setPayload((current) => ({ ...current, blockedAcks: { ...current.blockedAcks, [taskId]: subtaskKeys } }));
        return { ok: true };
      } catch {
        return { ok: false, error: "Could not save the answer." };
      }
    },
    [headers, squadId],
  );

  const { updatesByTask, latestByTask, lastUpdateAtByTask } = useMemo(() => {
    const byTask = new Map<string, StoryUpdateRow[]>();
    for (const update of payload.updates) {
      const rows = byTask.get(update.taskId);
      if (rows) rows.push(update);
      else byTask.set(update.taskId, [update]);
    }
    const latest = latestUpdateByTask(payload.updates);
    const lastAt = new Map([...latest].map(([taskId, row]) => [taskId, row.createdAt] as const));
    return { updatesByTask: byTask, latestByTask: latest, lastUpdateAtByTask: lastAt };
  }, [payload.updates]);

  return {
    updatesByTask,
    latestByTask,
    lastUpdateAtByTask,
    blockedAcks: payload.blockedAcks,
    now,
    addUpdate,
    deleteUpdate,
    answerBlockedNo,
  };
};
