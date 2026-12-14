/** Story ordering for the scheduling engine: quick schedule estimates and the greedy search that picks the order with the earliest releases. */
import {
  advanceByWorkingHours,
  getScheduleEpoch,
  resolveUatReleaseDate,
} from "../calendar";
import { resolveRemainingEffort } from "../remainingEffort";
import {
  isExcludedFromSchedule,
  isQcInProgressStatus,
  isTodoTaskStatus,
} from "../taskStatus";
import { effectiveReplanFromStep } from "../statusReplan";
import type { Config, ReleaseStrategy, Resource, Task } from "../types";
import {
  hasPoPriority,
  maxEnd,
  maxOfEnds,
  resolveAssignees,
  resolveBufferWindow,
  weightTask,
} from "./taskMath";
import { scheduleDiscipline } from "./workQueue";

const PRIMARY_RELEASE_EPS_MS = 60_000;

type ScheduleEstimate = {
  lastReleaseTime: number;
  releaseCurvePenalty: number;
};

const resolveReleaseStrategy = (config: Config): ReleaseStrategy =>
  config.releaseStrategy ?? "earliestStoriesFirst";

const computeReleaseCurvePenalty = (releaseTimesMs: number[]): number => {
  if (releaseTimesMs.length === 0) return 0;
  const sorted = [...releaseTimesMs].sort((a, b) => a - b);
  const k = sorted.length;
  let penalty = 0;
  for (let index = 0; index < k; index += 1) {
    penalty += (k - index) * sorted[index];
  }
  return penalty;
};

const compareScheduleEstimates = (next: ScheduleEstimate, best: ScheduleEstimate, strategy: ReleaseStrategy): number => {
  const primaryDiff = next.lastReleaseTime - best.lastReleaseTime;
  if (Math.abs(primaryDiff) > PRIMARY_RELEASE_EPS_MS) {
    return primaryDiff;
  }
  if (strategy === "latestReleaseOnly") {
    return 0;
  }
  return next.releaseCurvePenalty - best.releaseCurvePenalty;
};

const estimateScheduleMetrics = (orderedTasks: Task[], resources: Resource[], config: Config): ScheduleEstimate => {
  const feAvailability = new Map<string, Date>();
  const beAvailability = new Map<string, Date>();
  const androidAvailability = new Map<string, Date>();
  const iosAvailability = new Map<string, Date>();
  const qcAvailability = new Map<string, Date>();

  const epoch = getScheduleEpoch(config);
  resources.forEach((resource) => {
    if (resource.type === "FE") feAvailability.set(resource.name, new Date(epoch));
    if (resource.type === "BE") beAvailability.set(resource.name, new Date(epoch));
    if (resource.type === "MO") {
      androidAvailability.set(resource.name, new Date(epoch));
      iosAvailability.set(resource.name, new Date(epoch));
    }
    if (resource.type === "QC") qcAvailability.set(resource.name, new Date(epoch));
  });

  let lastReleaseTime = epoch.getTime();
  const releaseTimesMs: number[] = [];

  orderedTasks.forEach((task) => {
    if (isExcludedFromSchedule(task.status)) {
      return;
    }
    const remaining = resolveRemainingEffort(task);

    const feAssignees = resolveAssignees(task.feDevs, "Unassigned-FE");
    const beAssignees = resolveAssignees(task.beDevs, "Unassigned-BE");
    const androidAssignees = resolveAssignees(task.androidDevs, "Unassigned-MO");
    const iosAssignees = resolveAssignees(task.iosDevs, "Unassigned-MO");
    const qcAssignees = resolveAssignees(task.qcs, "Unassigned-QC");

    const feBlocks = scheduleDiscipline(feAssignees, remaining.feHours, feAvailability, config);
    const beBlocks = scheduleDiscipline(beAssignees, remaining.beHours, beAvailability, config);
    // Estimator ignores moStartDate gating for speed (same as non-preemptive approx).
    const androidBlocks = scheduleDiscipline(
      androidAssignees,
      remaining.androidHours,
      androidAvailability,
      config,
    );
    const iosBlocks = scheduleDiscipline(iosAssignees, remaining.iosHours, iosAvailability, config);
    const feEnd = maxEnd(feBlocks);
    const beEnd = maxEnd(beBlocks);
    const androidEnd = maxEnd(androidBlocks);
    const iosEnd = maxEnd(iosBlocks);
    const devEnd = maxOfEnds(epoch, feEnd, beEnd, androidEnd, iosEnd);
    const integrationStart = remaining.integrationHours > 0 ? devEnd : null;
    const integrationEnd = integrationStart ? advanceByWorkingHours(integrationStart, remaining.integrationHours, config) : devEnd;

    qcAssignees.forEach((name) => {
      const existing = qcAvailability.get(name) ?? new Date(epoch);
      if (existing < integrationEnd) {
        qcAvailability.set(name, integrationEnd);
      }
    });

    const qcBlocks = scheduleDiscipline(qcAssignees, remaining.qcHours, qcAvailability, config);
    const qcEnd = maxEnd(qcBlocks);
    const { bufferEnd: bufferedEnd } = resolveBufferWindow(qcEnd, remaining.bufferHours, config);
    const uatReleaseDate = bufferedEnd ? resolveUatReleaseDate(bufferedEnd, config) : null;
    if (uatReleaseDate) {
      const releaseMs = uatReleaseDate.getTime();
      lastReleaseTime = Math.max(lastReleaseTime, releaseMs);
      releaseTimesMs.push(releaseMs);
    }
  });

  return {
    lastReleaseTime,
    releaseCurvePenalty: computeReleaseCurvePenalty(releaseTimesMs),
  };
};

const mergeNonPoOrder = (nonPo: Task[], chosenTodoPrefix: Task[], tailTodosSorted: Task[]): Task[] => {
  const queue = [...chosenTodoPrefix, ...tailTodosSorted];
  return nonPo.map((task) => (isTodoTaskStatus(task.status) ? (queue.shift() as Task) : task));
};

/**
 * Greedy next-story search is O(n²) full schedule estimates. Above this size, fall back to
 * weight sort so status/hour edits stay responsive on large boards.
 */
const MAX_GREEDY_ORDER_SEARCH = 12;

const byScheduleWeightAsc = (a: Task, b: Task) => weightTask(a) - weightTask(b);

/** Orders the stories for scheduling: replanned and PO-ranked stories first, then the rest in the order that releases earliest. */
export const buildPlannedOrder = (tasks: Task[], resources: Resource[], config: Config): Task[] => {
  const strategy = resolveReleaseStrategy(config);
  // Testing stories lead the replanned front: their QC already started, so the QC finishes them first
  // when Order numbers tie (a better Order number still wins in the QC queue).
  const replannedFront = tasks
    .filter((task) => effectiveReplanFromStep(task) !== "Start" && !isExcludedFromSchedule(task.status))
    .sort((a, b) => Number(isQcInProgressStatus(b.status)) - Number(isQcInProgressStatus(a.status)));
  const replannedFrontIds = new Set(replannedFront.map((task) => task.id));
  const remainingTasks = tasks.filter((task) => !replannedFrontIds.has(task.id));
  const prioritized = tasks
    .filter((task) => !replannedFrontIds.has(task.id) && hasPoPriority(task))
    .sort((a, b) => {
      const rankDelta = (a.poPriority ?? 0) - (b.poPriority ?? 0);
      if (rankDelta !== 0) return rankDelta;
      return weightTask(a) - weightTask(b);
    });

  const nonPo = remainingTasks.filter((task) => !hasPoPriority(task));
  const orderedPrefix = [...replannedFront, ...prioritized];

  if (strategy === "latestReleaseOnly") {
    let remaining = [...nonPo];
    if (remaining.length > MAX_GREEDY_ORDER_SEARCH) {
      return [...orderedPrefix, ...remaining.sort(byScheduleWeightAsc)];
    }
    const orderedOut = [...orderedPrefix];
    while (remaining.length > 0) {
      let bestIndex = 0;
      let bestMetrics = estimateScheduleMetrics(
        [
          ...orderedOut,
          remaining[0],
          ...remaining.slice(1).sort(byScheduleWeightAsc),
        ],
        resources,
        config,
      );
      remaining.forEach((candidate, index) => {
        const tail = remaining
          .filter((_, idx) => idx !== index)
          .sort(byScheduleWeightAsc);
        const metrics = estimateScheduleMetrics([...orderedOut, candidate, ...tail], resources, config);
        if (compareScheduleEstimates(metrics, bestMetrics, "latestReleaseOnly") < 0) {
          bestMetrics = metrics;
          bestIndex = index;
        }
      });
      orderedOut.push(remaining[bestIndex]);
      remaining = remaining.filter((_, index) => index !== bestIndex);
    }
    return orderedOut;
  }

  const todoReorderable = nonPo.filter((task) => isTodoTaskStatus(task.status));
  if (todoReorderable.length > MAX_GREEDY_ORDER_SEARCH) {
    return [
      ...orderedPrefix,
      ...mergeNonPoOrder(nonPo, [...todoReorderable].sort(byScheduleWeightAsc), []),
    ];
  }

  const chosenTodoSequence: Task[] = [];
  let remainingTodos = [...todoReorderable];

  while (remainingTodos.length > 0) {
    let bestIndex = 0;
    let bestMetrics = estimateScheduleMetrics(
      [
        ...orderedPrefix,
        ...mergeNonPoOrder(
          nonPo,
          [...chosenTodoSequence, remainingTodos[0]],
          remainingTodos.slice(1).sort(byScheduleWeightAsc),
        ),
      ],
      resources,
      config,
    );
    remainingTodos.forEach((candidate, index) => {
      const tail = remainingTodos
        .filter((_, idx) => idx !== index)
        .sort(byScheduleWeightAsc);
      const merged = mergeNonPoOrder(nonPo, [...chosenTodoSequence, candidate], tail);
      const metrics = estimateScheduleMetrics([...orderedPrefix, ...merged], resources, config);
      if (compareScheduleEstimates(metrics, bestMetrics, strategy) < 0) {
        bestMetrics = metrics;
        bestIndex = index;
      }
    });
    chosenTodoSequence.push(remainingTodos[bestIndex]);
    remainingTodos = remainingTodos.filter((_, index) => index !== bestIndex);
  }

  return [...orderedPrefix, ...mergeNonPoOrder(nonPo, chosenTodoSequence, [])];
};
