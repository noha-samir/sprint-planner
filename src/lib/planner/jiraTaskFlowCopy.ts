/**
 * One wording for how a new task meets Jira.
 * Used by the Tasks menu, Pull and Push, the add dialogs, and Help.
 */

export const TASKS_MENU_NOTE =
  "Add a row here and paste its Jira link to sync it. Or use Pull — it brings in extra tickets from the open sprint, leftover open work from closed sprints, and tickets with no sprint assigned to the EM.";

export const ADD_SINGULAR_HINT =
  "Creates one local row. Choose its type and whether the board shows it on an open sprint or under No sprint. Paste a Jira link afterwards so Push and Pull can sync it. This does not write to Jira.";

export const BULK_INSERT_HINT =
  "Paste several rows. Put the Jira link in the Link column for each row you want to sync. Tickets already in the open sprint, leftover from a closed sprint, or assigned to the EM with no sprint can be left in Jira and pulled instead.";

export const ZERO_HOUR_TICKETS_HINT =
  "Lists every story of the squad (any sprint, ignoring filters) whose development or testing estimate is missing or 0, and every open sub-task whose own hours are, grouped by story with the sub-tasks under their story, and copies their Jira links. A tag marks stories outside the open sprint. Finished, Blocked, Staging, UAT, Ready for Production and Production tickets are left out, and so are design, test, and automation tickets.";

export const ADD_TASK_INTRO =
  "This adds a row on the board. It does not create a Jira ticket. Paste the ticket's link on the row afterwards so Push and Pull can sync it. To import tickets that are already in Jira, use Actions → Pull from Jira.";

export const ADD_TASK_NO_OPEN_SPRINT =
  "No open sprint is on the board yet. Pull from Jira loads the current sprint. You can still add a row with no sprint.";

export const BULK_ADD_LINK_NOTE =
  "A Jira link is what lets that row sync. You do not have to paste tickets that are already in the open sprint, leftover open work from a closed sprint, or assigned to the EM with no sprint — Pull from Jira adds those.";

export const STORY_LINK_HINT =
  "Paste the Jira link so this row can sync. Without a link, Push and Pull skip it.";

/** Hover on Push to Jira in the Actions menu. */
export const ACTIONS_MENU_PUSH_HOVER =
  "Push updates selected rows that have a Jira link.";

/** Hover on Pull from Jira in the Actions menu. */
export const ACTIONS_MENU_PULL_HOVER =
  "Pull updates those rows and also adds missing squad tickets from the open sprint, leftover open work from closed sprints, and tickets with no sprint assigned to the EM.";

export const PUSH_ACTION_HINT =
  "Send the selected rows that already have a Jira link to those tickets. Does not create a ticket and does not change the sprint. Rows with no link are skipped. Discoped never pushes.";

/** Hover on Push to Jira, the Needs push hint, both confirm dialogs, and Help. */
export const PUSH_CREATES_NOTE =
  "Push creates or updates one Jira subtask for each BE, FE, and Mobile person on the story (Android, and iOS when Needs iOS is on), even when their hours are 0. That person's hours are written on the subtask. The story's Development estimate is those hours added together, and the Testing estimate is the QC hours.";

export const PULL_ACTION_HINT =
  "Refresh the selected rows that have a Jira link, and add missing squad tickets: the open sprint, leftover open work from closed sprints, and tickets with no sprint assigned to the EM.";

export const JIRA_SPRINT_ACTION_HINT =
  "Needs a Jira link. Add puts the ticket on an open Jira sprint. Remove takes it out of an active or future sprint. A ticket that is only in a closed sprint stays there. If the sprint has not been read, pull first.";

export const SPRINT_FILTER_SUBTITLE =
  "Open is Jira's active sprint. No sprint is a missing link or a backlog ticket. Closed and future sprints, and linked rows not read yet, show under All.";

export const SPRINT_FILTER_OPEN_HINT = "Stories Jira has in the active sprint.";

export const SPRINT_FILTER_NONE_HINT =
  "No Jira link yet, or Jira says the ticket is in the backlog.";

export const SPRINT_FILTER_ALL_HINT =
  "Every story, including closed sprints, future sprints, and linked rows whose sprint has not been read. Pull those to read the sprint.";

/** What Pull will add, named in the confirm dialog. */
export const PULL_IMPORT_SOURCES =
  "the open sprint, leftover open work from closed sprints, and tickets with no sprint assigned to the EM";
