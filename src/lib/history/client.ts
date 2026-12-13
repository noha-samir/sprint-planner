/** Browser-side helper that sends a sprint snapshot to the History API. */
import type { Config, Resource, Task } from "@/lib/scheduler/types";

interface ArchiveSprintPayload {
  tasks: Task[];
  resources: Resource[];
  config: Config;
  squadId?: string | null;
}

/** POST the sprint's tasks, resources and config to `/api/history`. Throws with the server error on failure. */
export const archiveSprintSnapshot = async (payload: ArchiveSprintPayload): Promise<void> => {
  const { squadId, ...body } = payload;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (squadId) {
    headers["x-squad-id"] = squadId;
  }
  const response = await fetch("/api/history", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    let detail = "";
    try {
      const data = (await response.json()) as { error?: string };
      detail = data.error?.trim() ? `: ${data.error.trim()}` : "";
    } catch {
      /* ignore non-JSON error bodies */
    }
    throw new Error(`Failed to archive sprint to History (HTTP ${response.status})${detail}`);
  }
};

/** What the server returns after a new sprint starts. */
export type StartedSprint = { updatedAt: string | null; keptResources: Resource[] };

/**
 * Start a new sprint on the server: archive the closing board and save the new one in one
 * transaction (POST /api/board/sprints). Throws with a readable message when nothing was saved.
 */
export const startSprintOnServer = async (input: {
  squadId: string;
  archive: { tasks: Task[]; resources: Resource[]; config: Config };
  board: Record<string, unknown>;
}): Promise<StartedSprint> => {
  const response = await fetch("/api/board/sprints", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-squad-id": input.squadId },
    body: JSON.stringify({ archive: input.archive, board: input.board }),
  });
  const data = (await response.json().catch(() => null)) as {
    error?: string;
    updatedAt?: string;
    keptResources?: Resource[];
  } | null;
  if (response.status === 409) {
    throw new Error("Someone else saved this board just now. Reload the board, then start the new sprint again.");
  }
  if (!response.ok) {
    const detail = data?.error?.trim() ? `: ${data.error.trim()}` : "";
    throw new Error(`Could not start the new sprint (HTTP ${response.status})${detail}. The live board was left unchanged.`);
  }
  return {
    updatedAt: typeof data?.updatedAt === "string" ? data.updatedAt : null,
    keptResources: Array.isArray(data?.keptResources) ? data.keptResources : [],
  };
};

