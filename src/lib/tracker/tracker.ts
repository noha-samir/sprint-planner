import "server-only";

import type { loadOpenSprintHours } from "@/lib/integrations/jira/capacityHours";
import type { verifyJiraConnection } from "@/lib/integrations/jira/client";
import type {
  addIssueComment,
  deleteIssueComment,
  listIssueComments,
  updateIssueComment,
} from "@/lib/integrations/jira/comments";
import type { loadDeliveryDetails, loadDeliveryReport } from "@/lib/integrations/jira/deliveryReportFetch";
import type { buildDeliveryWorkbook } from "@/lib/integrations/jira/deliveryReportExcel";
import type {
  discoverEmStoriesFromJira,
  discoverStandaloneTasksFromJira,
} from "@/lib/integrations/jira/discoverEmStories";
import type { fetchJiraIssuePreview } from "@/lib/integrations/jira/issuePreview";
import type {
  listOpenJiraSprints,
  moveJiraIssueToBacklog,
  moveJiraIssueToSprint,
  moveJiraIssuesToSprint,
} from "@/lib/integrations/jira/jiraSprintRemote";
import type { suggestMentionUsers } from "@/lib/integrations/jira/mentionUsers";
import type { verifyJiraEmailAndApiKey } from "@/lib/integrations/jira/signIn";
import type { syncTaskFromJira } from "@/lib/integrations/jira/pullFromJira";
import type { syncTaskToJira } from "@/lib/integrations/jira/pushSubtasks";
import type { checkTransitionHours } from "@/lib/integrations/jira/transitionHours";
import type { checkPushProblems } from "@/lib/integrations/jira/pushCheck";
import type { findRemoteJiraChanges } from "@/lib/integrations/jira/remoteChanges";
import type { findOtherSquadStories } from "@/lib/integrations/jira/storySquads";
import type { fetchJiraUserByAccountId, searchJiraUsers } from "@/lib/integrations/jira/userSearch";

/**
 * The issue tracker the planner talks to (Jira today). API routes call the tracker through this
 * interface, never a tracker module directly, so another tool can be plugged in by writing one
 * more implementation and returning it from `getTracker()`.
 *
 * The data shapes are the planner's own (stories, sub-task meta, delivery report); a new tracker
 * maps its API to them. The shapes keep their Jira names until the data columns are renamed
 * (improvement plan A-1, step 4).
 */
export interface Tracker {
  /** Name shown to people, e.g. in error messages. */
  readonly name: string;
  /** Check a person's credentials; null when the tracker refuses them. */
  verifyConnection: typeof verifyJiraConnection;
  /**
   * Sign-in: check an email and that person's API key for this tracker. Returns the tracker
   * account (id, email, name), or null when the tracker refuses them. The key is then stored
   * encrypted and used for that person's tracker calls.
   *
   * TODO(tracker): with Jira this is the Jira API key. A new tracker signs people in the same
   * way, with an API key (or personal access token) from that tool, checked here against its
   * "current user" endpoint. If the new tool has no such key, sign-in needs another method.
   */
  verifySignIn: typeof verifyJiraEmailAndApiKey;
  stories: {
    /** Read one story (and its sub-tasks) into a board patch. */
    pull: typeof syncTaskFromJira;
    /** Write one story's estimates, people and status to the tracker. */
    push: typeof syncTaskToJira;
    /** Hours fields a push would leave empty that the status change needs (J-1), for the Push dialog. */
    checkHours: typeof checkTransitionHours;
    /** The check before Push: what would stop it (read only). */
    checkPush: typeof checkPushProblems;
    /** Stories changed in the tracker since the board last synced them. */
    findRemoteChanges: typeof findRemoteJiraChanges;
    /** Stories the tracker gives to another squad (its Squad field), by issue key. */
    findOtherSquads: typeof findOtherSquadStories;
    /** EM stories in the open sprint, leftovers and the EM's backlog that are not on the board. */
    discoverEmStories: typeof discoverEmStoriesFromJira;
    /** Standalone tasks (bugs, tasks, spikes) the board does not have yet. */
    discoverStandaloneTasks: typeof discoverStandaloneTasksFromJira;
    /** Short preview for the story-link hover card. */
    preview: typeof fetchJiraIssuePreview;
  };
  comments: {
    list: typeof listIssueComments;
    add: typeof addIssueComment;
    update: typeof updateIssueComment;
    remove: typeof deleteIssueComment;
  };
  sprints: {
    /** The project's open sprints. */
    listOpen: typeof listOpenJiraSprints;
    /** Largest number of issues `moveIssues` accepts in one call. */
    readonly moveBatchSize: number;
    moveIssues: typeof moveJiraIssuesToSprint;
    moveIssue: typeof moveJiraIssueToSprint;
    moveToBacklog: typeof moveJiraIssueToBacklog;
  };
  users: {
    /** People to @mention: the squad roster first, then the tracker's user search. */
    suggestMentions: typeof suggestMentionUsers;
    search: typeof searchJiraUsers;
    byAccountId: typeof fetchJiraUserByAccountId;
  };
  delivery: {
    /** The delivery list for a date range. */
    loadReport: typeof loadDeliveryReport;
    /** Worked / completed / released flags for some of the listed tickets. */
    loadDetails: typeof loadDeliveryDetails;
    /** The report as an Excel file. Loaded on demand, so the Excel library stays out of other requests. */
    buildWorkbook: typeof buildDeliveryWorkbook;
  };
  capacity: {
    /** Development and testing hours per person on the squad's open-sprint issues (read only). */
    openSprintHours: typeof loadOpenSprintHours;
  };
}
