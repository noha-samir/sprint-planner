import "server-only";

import { loadOpenSprintHours } from "@/lib/integrations/jira/capacityHours";
import { verifyJiraConnection } from "@/lib/integrations/jira/client";
import {
  addIssueComment,
  deleteIssueComment,
  listIssueComments,
  updateIssueComment,
} from "@/lib/integrations/jira/comments";
import { loadDeliveryDetails, loadDeliveryReport } from "@/lib/integrations/jira/deliveryReportFetch";
import {
  discoverEmStoriesFromJira,
  discoverStandaloneTasksFromJira,
} from "@/lib/integrations/jira/discoverEmStories";
import { fetchJiraIssuePreview } from "@/lib/integrations/jira/issuePreview";
import {
  JIRA_SPRINT_MOVE_BATCH,
  listOpenJiraSprints,
  moveJiraIssueToBacklog,
  moveJiraIssueToSprint,
  moveJiraIssuesToSprint,
} from "@/lib/integrations/jira/jiraSprintRemote";
import { suggestMentionUsers } from "@/lib/integrations/jira/mentionUsers";
import { verifyJiraEmailAndApiKey } from "@/lib/integrations/jira/signIn";
import { syncTaskFromJira } from "@/lib/integrations/jira/pullFromJira";
import { syncTaskToJira } from "@/lib/integrations/jira/pushSubtasks";
import { checkTransitionHours } from "@/lib/integrations/jira/transitionHours";
import { checkPushProblems } from "@/lib/integrations/jira/pushCheck";
import { findRemoteJiraChanges } from "@/lib/integrations/jira/remoteChanges";
import { findOtherSquadStories } from "@/lib/integrations/jira/storySquads";
import { fetchJiraUserByAccountId, searchJiraUsers } from "@/lib/integrations/jira/userSearch";
import type { Tracker } from "./tracker";

/** The Jira Cloud tracker: REST v3 and Jira Software (Agile) through the shared Jira client. */
export const jiraTracker: Tracker = {
  name: "Jira",
  verifyConnection: verifyJiraConnection,
  verifySignIn: verifyJiraEmailAndApiKey,
  stories: {
    pull: syncTaskFromJira,
    push: syncTaskToJira,
    checkHours: checkTransitionHours,
    checkPush: checkPushProblems,
    findRemoteChanges: findRemoteJiraChanges,
    findOtherSquads: findOtherSquadStories,
    discoverEmStories: discoverEmStoriesFromJira,
    discoverStandaloneTasks: discoverStandaloneTasksFromJira,
    preview: fetchJiraIssuePreview,
  },
  comments: {
    list: listIssueComments,
    add: addIssueComment,
    update: updateIssueComment,
    remove: deleteIssueComment,
  },
  sprints: {
    listOpen: listOpenJiraSprints,
    moveBatchSize: JIRA_SPRINT_MOVE_BATCH,
    moveIssues: moveJiraIssuesToSprint,
    moveIssue: moveJiraIssueToSprint,
    moveToBacklog: moveJiraIssueToBacklog,
  },
  users: {
    suggestMentions: suggestMentionUsers,
    search: searchJiraUsers,
    byAccountId: fetchJiraUserByAccountId,
  },
  delivery: {
    loadReport: loadDeliveryReport,
    loadDetails: loadDeliveryDetails,
    buildWorkbook: async (report) =>
      (await import("@/lib/integrations/jira/deliveryReportExcel")).buildDeliveryWorkbook(report),
  },
  capacity: {
    openSprintHours: loadOpenSprintHours,
  },
};
