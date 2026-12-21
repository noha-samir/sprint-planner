/** What the runner hands to the tests: base URL, the run's squads and users, and their session cookies. */
import { readFileSync } from "node:fs";
import path from "node:path";

export type E2ERole = "admin" | "em" | "editor" | "reviewer" | "otherEm" | "revoked";

export type E2EState = {
  run: string;
  baseUrl: string;
  squads: { north: string; south: string; realSquadId: string | null };
  emails: Record<E2ERole, string>;
  /** A Backend developer at home on the north squad (no sign-in), for the Capacity tests. */
  developer: { email: string; accountId: string; name: string };
  cookies: Record<E2ERole, string>;
  statusName: string;
  /** The fake Jira (T-8): its local address, and the Jira account id of the north squad's EM there. */
  fakeJira: { baseUrl: string; emAccountId: string };
};

export const STATE_FILE = path.resolve("e2e/.state.json");

/** Read the state the runner wrote for this run. */
export const readState = (): E2EState => JSON.parse(readFileSync(STATE_FILE, "utf8")) as E2EState;
