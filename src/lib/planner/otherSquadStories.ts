/** Board stories that Jira's Squad field gives to another squad (browser-safe; the Dashboard removes them). */
import { parseJiraIssueKey } from "@/lib/tracker/shared";
import type { Task } from "@/lib/scheduler/types";

/** Most keys one squad check sends (the API takes up to 500). */
export const SQUAD_CHECK_CHUNK = 500;

/** A board story Jira gives to another squad, with its Jira link (empty when the board had none) to open it. */
export type OtherSquadStory = { taskId: string; key: string; storyName: string; squad: string; link: string };

/** The Jira key of a board story (from its link, else from the stored Jira link), upper case, or null. */
export const boardStoryJiraKey = (task: Pick<Task, "storyLink" | "jira">): string | null =>
  parseJiraIssueKey(task.storyLink ?? "") ?? (task.jira?.parentIssueKey?.trim().toUpperCase() || null);

/** Distinct Jira keys of the board's stories, in board order. */
export const boardStoryJiraKeys = (tasks: ReadonlyArray<Pick<Task, "storyLink" | "jira">>): string[] => [
  ...new Set(tasks.map(boardStoryJiraKey).filter((key): key is string => Boolean(key))),
];

/**
 * The board stories whose Jira key the check put under another squad.
 * @param otherSquadByKey - Issue key → other squad name (null or missing = this squad, empty field, or not read).
 */
export const storiesInOtherSquads = (
  tasks: ReadonlyArray<Pick<Task, "id" | "storyName" | "storyLink" | "jira">>,
  otherSquadByKey: Readonly<Record<string, string | null>>,
): OtherSquadStory[] =>
  tasks.flatMap((task) => {
    const key = boardStoryJiraKey(task);
    const squad = key ? otherSquadByKey[key] : null;
    const link = /^https?:\/\//i.test(task.storyLink?.trim() ?? "") ? task.storyLink.trim() : "";
    return key && squad ? [{ taskId: task.id, key, storyName: task.storyName, squad, link }] : [];
  });
