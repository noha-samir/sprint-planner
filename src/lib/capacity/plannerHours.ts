/**
 * Planner estimates on the Capacity page: each person's development and QC hours on the open squad's board, so
 * capacity is right as soon as stories are estimated in planning. A story's hours of one kind (development or
 * testing) come from the planner until Jira has hours of that kind for the story, then from Jira: never both.
 */
import { isCountedCapacityStatus, parseJiraIssueKey, type JiraStoryKeys } from "@/lib/tracker/shared";
import { splitHours } from "@/lib/scheduler/engine/taskMath";
import { resolveRemainingEffort } from "@/lib/scheduler/remainingEffort";
import { behavesLikeStatus, isReleasedTaskStatus } from "@/lib/scheduler/taskStatus";
import type { Task } from "@/lib/scheduler/types";

/** The part of a story a person works on. */
export type PlannerRole = "fe" | "be" | "android" | "ios" | "qc";

export const PLANNER_ROLE_LABELS: Record<PlannerRole, string> = {
  fe: "Front-end",
  be: "Back-end",
  android: "Android",
  ios: "iOS",
  qc: "QC",
};

/** One person's planner hours on one story. */
export type PlannerStoryHours = { taskId: string; storyName: string; storyKey: string | null; role: PlannerRole; hours: number };

/** One person's planner hours: the total and the stories behind it. */
export type PlannerPersonHours = { hours: number; stories: PlannerStoryHours[] };

/** What the last Jira read says about stories: null when Jira was never read for the squad. */
export type JiraStoryCoverage = {
  /** Stories with Jira hours per kind; null for a read saved before story keys were kept. */
  storyKeys: JiraStoryKeys | null;
} | null;

/** The Jira key of a planner story: from its last push, else from its story link. */
export const plannerStoryKey = (task: Pick<Task, "jira" | "storyLink">): string | null =>
  task.jira?.parentIssueKey?.trim().toUpperCase() || parseJiraIssueKey(task.storyLink ?? "");

/**
 * Whether Jira already counts this kind of hours for the story. An older read without story keys counts every
 * story that has a Jira key as covered, so nothing is counted twice until the next refresh.
 */
const coveredByJira = (coverage: JiraStoryCoverage, kind: keyof JiraStoryKeys, storyKey: string | null): boolean => {
  if (!coverage || !storyKey) return false;
  if (!coverage.storyKeys) return true;
  return coverage.storyKeys[kind].includes(storyKey);
};

const round2 = (value: number) => Math.round(value * 100) / 100;

/** A confirmed remaining value when the EM set one, else the hours still to do. */
const pick = (confirmed: number | null | undefined, remaining: number) =>
  typeof confirmed === "number" && Number.isFinite(confirmed) ? Math.max(0, confirmed) : remaining;

/**
 * Each person's planner hours (keyed by roster name) on the board's stories of this sprint.
 * Only stories in a counted status and not carried to the next sprint count, with their remaining hours (after
 * Mark progress, or the EM-confirmed remaining hours). Development hours are shared evenly by the developers of
 * that part, QC hours by the QC engineers; integration and buffer hours are not a person's work and do not count.
 */
export const plannerHoursByPerson = (tasks: readonly Task[], coverage: JiraStoryCoverage): Record<string, PlannerPersonHours> => {
  const result: Record<string, PlannerPersonHours> = {};
  const add = (name: string, story: Omit<PlannerStoryHours, "hours">, hours: number) => {
    const key = name.trim();
    if (!key || hours <= 0) return;
    const person = (result[key] ??= { hours: 0, stories: [] });
    person.hours += hours;
    person.stories.push({ ...story, hours: round2(hours) });
  };
  const share = (names: readonly string[], hours: number, story: Omit<PlannerStoryHours, "hours">) => {
    const people = names.filter((name) => name.trim());
    if (people.length === 0 || hours <= 0) return;
    splitHours(hours, people.length).forEach((chunk, index) => add(people[index], story, chunk));
  };

  for (const task of tasks) {
    if (task.carryToNextSprint || isReleasedTaskStatus(task.status)) continue;
    if (!isCountedCapacityStatus(behavesLikeStatus(task.status))) continue;
    const storyKey = plannerStoryKey(task);
    const base = { taskId: task.id, storyName: task.storyName, storyKey };
    const effort = resolveRemainingEffort(task);
    if (!coveredByJira(coverage, "development", storyKey)) {
      share(task.feDevs, pick(task.remainingFeHours, effort.feHours), { ...base, role: "fe" });
      share(task.beDevs, pick(task.remainingBeHours, effort.beHours), { ...base, role: "be" });
      share(task.androidDevs, pick(task.remainingAndroidHours, effort.androidHours), { ...base, role: "android" });
      if (task.needsIos) share(task.iosDevs, pick(task.remainingIosHours, effort.iosHours), { ...base, role: "ios" });
    }
    if (!coveredByJira(coverage, "testing", storyKey)) {
      share(task.qcs, pick(task.remainingQcHours, effort.qcHours), { ...base, role: "qc" });
    }
  }
  for (const person of Object.values(result)) person.hours = round2(person.hours);
  return result;
};
