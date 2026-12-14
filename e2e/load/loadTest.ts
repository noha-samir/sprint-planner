/**
 * Load and stress test, started by `npm run e2e:load` (e2e/run.ts prepares data and the server).
 *
 * - Reads at rising concurrency on the run's test squad (board, settings, history), plus
 *   read-only board loads of one real squad as the test super admin (never written).
 * - Two writers keep saving a 60-story board on the test squad during every stage.
 * - A burst of 10 saves from the same version checks that exactly one wins and the rest get 409.
 *
 * Results are per stage: requests, requests per second, p50 / p95 / p99 / max latency, and
 * failures (any 5xx, network error or unexpected status). Exits 1 if any request failed.
 */
import { readState, type E2ERole } from "../support/state";

const state = readState();
const STAGES = (process.env.E2E_LOAD_STAGES ?? "5,10,25,50").split(",").map(Number);
const STAGE_SECONDS = Number(process.env.E2E_LOAD_SECONDS ?? 20);

type Sample = { name: string; ms: number; status: number };

const headers = (role: E2ERole, squadId = state.squads.north): Record<string, string> => ({
  cookie: state.cookies[role],
  origin: state.baseUrl,
  "x-squad-id": squadId,
  "content-type": "application/json",
});

const timed = async (name: string, run: () => Promise<Response>): Promise<Sample> => {
  const started = performance.now();
  try {
    const response = await run();
    await response.arrayBuffer();
    return { name, ms: performance.now() - started, status: response.status };
  } catch {
    return { name, ms: performance.now() - started, status: 0 };
  }
};

const get = (name: string, path: string, role: E2ERole, squadId?: string) =>
  timed(name, () => fetch(`${state.baseUrl}${path}`, { headers: headers(role, squadId) }));

const stories = (count: number, round: number) =>
  Array.from({ length: count }, (_, index) => ({
    id: `e2e-${state.run}-load-${index}`,
    storyName: `Load story ${index} r${round}`,
    storyLink: "",
    status: index % 3 === 0 ? "In Progress" : "To Do",
    issueType: "Story",
    jiraSprintState: "active",
    feHours: 4,
    beHours: 6,
    qcHours: 3,
  }));

const readBoard = async (): Promise<{ updatedAt: string | null }> =>
  (await (await fetch(`${state.baseUrl}/api/board`, { headers: headers("editor") })).json()) as { updatedAt: string | null };

const save = async (round: number): Promise<Sample> => {
  const board = await readBoard();
  return timed("board save", () =>
    fetch(`${state.baseUrl}/api/board`, {
      method: "POST",
      headers: headers("editor"),
      body: JSON.stringify({ tasks: stories(60, round), baseUpdatedAt: board.updatedAt }),
    }),
  );
};

const pickRead = (): Promise<Sample> => {
  const roll = Math.random();
  if (roll < 0.6) return get("board read", "/api/board", "editor");
  if (roll < 0.75) return get("settings read", "/api/settings/board", "reviewer");
  if (roll < 0.9) return get("history read", "/api/history", "reviewer");
  return state.squads.realSquadId
    ? get("real squad read", "/api/board", "admin", state.squads.realSquadId)
    : get("board read", "/api/board", "editor");
};

const percentile = (values: number[], p: number) => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
};

const isFailure = (sample: Sample) =>
  sample.status === 0 || sample.status >= 500 || (sample.status >= 400 && !(sample.name === "board save" && sample.status === 409));

const report = (label: string, samples: Sample[], seconds: number) => {
  const names = [...new Set(samples.map((sample) => sample.name))];
  console.log(`\n${label}`);
  console.log("  endpoint          requests   req/s    p50 ms   p95 ms   p99 ms   max ms   409s   failures");
  for (const name of names) {
    const group = samples.filter((sample) => sample.name === name);
    const ms = group.map((sample) => sample.ms);
    const conflicts = group.filter((sample) => sample.status === 409).length;
    const failures = group.filter(isFailure).length;
    console.log(
      `  ${name.padEnd(17)} ${String(group.length).padStart(8)} ${(group.length / seconds).toFixed(1).padStart(7)} ${percentile(ms, 50).toFixed(0).padStart(9)} ${percentile(ms, 95).toFixed(0).padStart(8)} ${percentile(ms, 99).toFixed(0).padStart(8)} ${Math.max(...ms).toFixed(0).padStart(8)} ${String(conflicts).padStart(6)} ${String(failures).padStart(10)}`,
    );
  }
};

async function runStage(concurrency: number): Promise<Sample[]> {
  const samples: Sample[] = [];
  const until = Date.now() + STAGE_SECONDS * 1000;
  let round = 0;
  const reader = async () => {
    while (Date.now() < until) samples.push(await pickRead());
  };
  const writer = async () => {
    while (Date.now() < until) samples.push(await save((round += 1)));
  };
  await Promise.all([...Array.from({ length: concurrency }, reader), writer(), writer()]);
  return samples;
}

async function burst(): Promise<{ ok: number; conflicts: number; other: number }> {
  const board = await readBoard();
  const results = await Promise.all(
    Array.from({ length: 10 }, (_, index) =>
      fetch(`${state.baseUrl}/api/board`, {
        method: "POST",
        headers: headers("editor"),
        body: JSON.stringify({ tasks: stories(20, 1000 + index), baseUpdatedAt: board.updatedAt }),
      }).then((response) => response.status),
    ),
  );
  return {
    ok: results.filter((status) => status === 200).length,
    conflicts: results.filter((status) => status === 409).length,
    other: results.filter((status) => status !== 200 && status !== 409).length,
  };
}

async function main() {
  console.log(`Load test against ${state.baseUrl} (production build on this machine, test database).`);
  console.log(`Stages: ${STAGES.join(", ")} concurrent readers + 2 writers, ${STAGE_SECONDS}s each.`);
  await save(0);
  let failed = 0;
  for (const concurrency of STAGES) {
    const samples = await runStage(concurrency);
    report(`Stage: ${concurrency} readers + 2 writers`, samples, STAGE_SECONDS);
    failed += samples.filter(isFailure).length;
  }
  const contention = await burst();
  console.log(`\nBurst of 10 saves from the same version: ${contention.ok} saved, ${contention.conflicts} got 409, ${contention.other} other.`);
  if (contention.ok !== 1 || contention.other > 0) failed += 1;
  console.log(failed === 0 ? "\nNo failures." : `\n${failed} failed request(s) or check(s).`);
  process.exit(failed === 0 ? 0 : 1);
}

void main();
