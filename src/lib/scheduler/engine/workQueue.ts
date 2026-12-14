/** Per-person work queues for the scheduling engine: preemptive hourly booking by priority, and the simple sequential booking used by estimates. */
import { configForPerson } from "@/lib/planner/personCapacity";
import { advanceByWorkingHours, getScheduleEpoch, nextWorkingStart } from "../calendar";
import type { Config, ScheduledBlock } from "../types";
import { splitHours } from "./taskMath";

/** One person's remaining hours on one story in one discipline, with when it may start. */
export type DisciplineWorkItem = {
  taskId: string;
  assignee: string;
  remainingHours: number;
  readyAt: Date;
  poPriority: number | null;
  orderIndex: number;
};

const PREEMPTION_QUANTUM_HOURS = 1;

const compareWorkItems = (left: DisciplineWorkItem, right: DisciplineWorkItem): number => {
  const leftRank = left.poPriority ?? Number.MAX_SAFE_INTEGER;
  const rightRank = right.poPriority ?? Number.MAX_SAFE_INTEGER;
  if (leftRank !== rightRank) return leftRank - rightRank;
  if (left.orderIndex !== right.orderIndex) return left.orderIndex - right.orderIndex;
  return left.taskId.localeCompare(right.taskId);
};

/** Books work items per person in one-hour slices, always taking the best-ranked ready item; returns blocks per story. */
export const scheduleWorkItems = (
  workItems: DisciplineWorkItem[],
  availability: Map<string, Date>,
  config: Config,
): Map<string, ScheduledBlock[]> => {
  const blocksByTaskId = new Map<string, ScheduledBlock[]>();
  if (workItems.length === 0) return blocksByTaskId;

  const grouped = new Map<string, DisciplineWorkItem[]>();
  workItems.forEach((item) => {
    const existing = grouped.get(item.assignee) ?? [];
    existing.push({ ...item });
    grouped.set(item.assignee, existing);
  });

  grouped.forEach((items, assignee) => {
    const personConfig = configForPerson(config, assignee);
    let cursor = availability.get(assignee) ?? getScheduleEpoch(personConfig);
    while (items.some((item) => item.remainingHours > 0)) {
      const normalizedCursor = nextWorkingStart(cursor, personConfig);
      const eligible = items
        .filter((item) => item.remainingHours > 0 && item.readyAt.getTime() <= normalizedCursor.getTime())
        .sort(compareWorkItems);

      if (eligible.length === 0) {
        const pending = items.filter((item) => item.remainingHours > 0);
        const [firstPending, ...restPending] = pending;
        const nextReady = restPending.reduce(
          (minimum, item) => (item.readyAt.getTime() < minimum.getTime() ? item.readyAt : minimum),
          firstPending.readyAt,
        );
        cursor = nextWorkingStart(nextReady, personConfig);
        continue;
      }

      const chosen = eligible[0];
      const slice = Math.min(PREEMPTION_QUANTUM_HOURS, chosen.remainingHours);
      const start = normalizedCursor;
      const end = advanceByWorkingHours(start, slice, personConfig);
      chosen.remainingHours = Math.max(0, chosen.remainingHours - slice);
      cursor = end;

      const list = blocksByTaskId.get(chosen.taskId) ?? [];
      const last = list[list.length - 1];
      if (
        last &&
        last.resourceName === assignee &&
        last.end.getTime() === start.getTime()
      ) {
        last.end = end;
        last.hours += slice;
      } else {
        list.push({ resourceName: assignee, start, end, hours: slice });
      }
      blocksByTaskId.set(chosen.taskId, list);
    }
    availability.set(assignee, cursor);
  });

  return blocksByTaskId;
};

/** Books a discipline's hours for one story straight through, split evenly across its assignees. */
export const scheduleDiscipline = (
  assignees: string[],
  totalHours: number,
  availability: Map<string, Date>,
  config: Config,
): ScheduledBlock[] => {
  if (totalHours <= 0 || assignees.length === 0) {
    return [];
  }
  const chunks = splitHours(totalHours, assignees.length);

  return assignees.map((name, index) => {
    const personConfig = configForPerson(config, name);
    const start = availability.get(name) ?? getScheduleEpoch(personConfig);
    const normalizedStart = nextWorkingStart(start, personConfig);
    const end = advanceByWorkingHours(normalizedStart, chunks[index], personConfig);
    availability.set(name, end);
    return { resourceName: name, start: normalizedStart, end, hours: chunks[index] };
  });
};
