import "server-only";

import { jiraTracker } from "./jiraTracker";
import type { Tracker } from "./tracker";

export type { Tracker } from "./tracker";

/**
 * The tracker the app uses. Jira is the only one today; to switch tools, add an implementation of
 * {@link Tracker} next to `jiraTracker.ts` and return it here.
 */
export const getTracker = (): Tracker => jiraTracker;

/*
 * Server helpers the routes and services use next to getTracker(): access checks that also load
 * the caller's tracker credentials, the squad's tracker settings, and the tracker side of people
 * (accounts, PM and EM lookups). Jira is the implementation today.
 */
export { requireReadAccess, requireSuperAdminAccess, requireWriteAccess } from "@/lib/integrations/jira/apiAuth";
export { readSquadJiraConfig, resolveJiraSiteUrl, writeSquadJiraConfig } from "@/lib/integrations/jira/configStore";
export { createMappedResource } from "@/lib/integrations/jira/createMappedResource";
export { isJiraSiteConfigured, normalizeJiraSiteUrl } from "@/lib/integrations/jira/credentials";
export { existingIssueKeySet } from "@/lib/integrations/jira/discoverEmStories";
export { resolveIsEmStory } from "@/lib/integrations/jira/emStoryFlag";
export { JiraApiError } from "@/lib/integrations/jira/jiraErrors";
export { provisionMissingSquadJiraConfigs } from "@/lib/integrations/jira/provisionSquadJira";
export { loadPullContext, pullFailureResponse } from "@/lib/integrations/jira/pullContext";
export { resolveHoursForDiscoveredTask } from "@/lib/integrations/jira/pullFromJira";
export { resolveSquadEmAccountId } from "@/lib/integrations/jira/squadEmAccount";
export { resolvePmStoryFlagsByIssueKeys, resolveSquadPmAccountIds, resolveSquadPmRosterNames } from "@/lib/integrations/jira/squadPmNames";
export { fetchJiraUserByAccountId, searchJiraUsers } from "@/lib/integrations/jira/userSearch";

