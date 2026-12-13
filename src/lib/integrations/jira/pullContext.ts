import { NextResponse } from "next/server";
import { publicErrorResponse } from "@/lib/http/publicErrorResponse";
import { readSquadJiraConfig } from "@/lib/integrations/jira/configStore";
import { JiraApiError } from "@/lib/integrations/jira/jiraErrors";
import { resolveSquadEmAccountId } from "@/lib/integrations/jira/squadEmAccount";
import { resolveSquadPmAccountIds } from "@/lib/integrations/jira/squadPmNames";
import type { SquadJiraConfig } from "@/lib/integrations/jira/types";

export type PullContext = {
  squadConfig: SquadJiraConfig;
  emAccountId: string | null;
  pmAccountIds: string[];
};

/** One squad config + EM/PM lookup shared by every story in a pull. */
const pullContextBySquad = new Map<string, { at: number; value: Promise<PullContext> }>();
const PULL_CONTEXT_MS = 20_000;

/**
 * Squad Jira config and EM/PM account ids for a pull.
 * Concurrent story pulls share one lookup for 20 seconds.
 * @param squadId - Active squad.
 */
export const loadPullContext = (squadId: string): Promise<PullContext> => {
  const cached = pullContextBySquad.get(squadId);
  if (cached && Date.now() - cached.at < PULL_CONTEXT_MS) return cached.value;
  const value = Promise.all([
    readSquadJiraConfig(squadId),
    resolveSquadEmAccountId(squadId),
    resolveSquadPmAccountIds(squadId),
  ]).then(([squadConfig, emAccountId, pmAccountIds]) => ({
    squadConfig,
    emAccountId,
    pmAccountIds,
  }));
  pullContextBySquad.set(squadId, { at: Date.now(), value });
  value.catch(() => {
    const current = pullContextBySquad.get(squadId);
    if (current?.value === value) pullContextBySquad.delete(squadId);
  });
  return value;
};

/**
 * JSON error for a pull that threw. Database pool errors are 503 so the client can retry.
 * Any other error is logged on the server and the user sees a generic message.
 * @param error - Caught failure from config lookup or Jira sync.
 */
export const pullFailureResponse = (error: unknown): NextResponse => {
  if (error instanceof JiraApiError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  const code = typeof error === "object" && error && "code" in error ? String(error.code) : "";
  if (code === "P2024" || code === "P1001" || code === "P1008" || code === "P1017") {
    return NextResponse.json(
      { error: "The database was busy. Wait a moment and pull again." },
      { status: 503 },
    );
  }
  return publicErrorResponse(error, "Failed to pull task from Jira", { event: "jira_pull_failed" });
};
