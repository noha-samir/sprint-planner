import "server-only";

import { jiraTracker } from "./jiraTracker";
import type { Tracker } from "./tracker";

export type { Tracker } from "./tracker";

/**
 * The tracker the app uses. Jira is the only one today; to switch tools, add an implementation of
 * {@link Tracker} next to `jiraTracker.ts` and return it here.
 */
export const getTracker = (): Tracker => jiraTracker;
