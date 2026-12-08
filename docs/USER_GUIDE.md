# User guide

How to use Sprint Planner day to day. Technical detail: [ARCHITECTURE.md](ARCHITECTURE.md). Short overview: [README](../README.md). The same content is available in-app under **Help** (`/docs`).

## Sign-in

1. Open the app.
2. Enter your company email and a **Jira personal API token**.
3. If you belong to multiple squads, pick one (editors only see squads where they are Editor).
4. You land on the Dashboard for that squad.

## Roles (what you can do)

```mermaid
flowchart TB
  subgraph sa [Super_Admin]
    saAll[All_tabs_edit]
  end
  subgraph em [EM]
    emPlan[Plan_plus_lifecycle]
    emView[View_ops_tabs]
  end
  subgraph ed [Editor]
    edPlan[Plan_no_lifecycle]
    edView[View_ops_tabs]
  end
  subgraph rv [Reviewer]
    rvView[View_everything]
  end
```

| Action | Super Admin | EM | Editor | Reviewer |
| --- | --- | --- | --- | --- |
| Edit stories / hours / assignees | Yes | Yes (squad) | Yes (squad) | No |
| Mark Progress / New Sprint / buffer | Yes | Yes | No | No |
| Add or remove a Jira sprint | Yes | Yes | Yes | No |
| Add or remove Squad people | Yes | Yes (own squad) | No | No |
| Edit days off | Yes | Anyone on own squad | Own days only | No |
| Edit sprint calendar / Jira fields / access | Yes | No (view) | No (view) | No (view) |
| Switch any squad | Yes | Own squad only | Locked to own | Own squad in the sidebar |

**Sprint lifecycle** = set buffer hours, Mark Progress Now, New Sprint. Adding or removing a Jira sprint is a separate story action.

## Tabs

### Dashboard (`/`)
Plan the sprint table: story link, BE/FE/Mobile/Integration/QC, PM + buffer, status, release dates, flags, tools (timeline modal, Jira updates). **Owner** filter: tick any mix of EM, Team, and PM (All clears them). A story shows when it matches one ticked group. Team is everyone who is not EM or a squad PM. PM is a story whose **Jira assignee** is a squad PM (User Management emails), or whose Product Managers column includes one.

### Timeline (`/timeline`)
Visual phase schedule for the active board.

### History (`/history`)
Browse archived sprint snapshots.

### Delivery (`/delivery`)
Jira delivery history for the active squad. Super admins and engineering managers open this tab. This is not the planner board and not a History snapshot.

- A ticket is listed when the squad worked it or released it inside the dates. One of those is enough. Created inside the dates is not enough on its own. An epic is not its own row. Its stories, bugs, tasks, and technical tasks are the rows, and the epic name stays on the row. **Worked**, **Completed**, **Released**, and **In progress** are separate flags. One ticket can count in more than one and still counts once in **Total**. Done is completed. A Bug, Production Bug, Task, Technical Task, or Spike ends at Done, so that day is its release. A subtask is not listed when its parent is in this squad. When the parent is another squad, our subtask stays and its release date is the parent's. Production, Released, and Closed count as on production. Click a summary card to show that list.
- Issue types saved under People & Jira stay off this report, and so do automation and design tickets. Click **Get report**. The page stays locked until the list is ready. The lock screen shows elapsed time and an estimate of the time left. A custom range can be at most 1 year. Click a summary card to filter the table. Returned to backlog counts a move back to Backlog or To Do inside the dates, after the ticket had been in a sprint. Product backlog that never entered a sprint is left out.
- The hours column is the Development and Testing **estimate** fields. Dev is the development estimate, test is the testing estimate, and total is those two added. An empty field is -, not zero. Logged worklogs are kept in the data and are not shown.
- Durations are calendar days. Excel export downloads only when you click Export.

### Squad (`/squad`)
One page for the open squad, in four tabs.

- **People.** Search any Jira user. Add them as a home member, or borrow someone whose home is another squad from Other squads. A second home squad is refused and the message names the home squad. Borrowed people are grouped by that home squad name, and only hours assigned on this squad count here. Home people show carried hours, new hours, and hours left after their days off. Days off are full-day ranges on the home squad and move that person's plan. An editor adds and edits only their own ranges. An engineering manager edits anyone on the squad. The Vacation tab lists everyone on the squad once, with the sprint calendar above that list. Public holidays stay on the Sprint tab and still apply to everyone. Carried hours can be edited on the person's stories; saving changes that story's remaining hours by the difference.
- **Sprint.** This squad's start, hours per day, and public holidays. Edit: super admin.
- **Jira.** Site, project, field ids, Squad option, and delivery types. Super admin edits. An engineering manager can view the open squad. Saving a new squad still fills shared field ids and looks up that squad's own option.
- **Access.** Squads, EM and PM emails, and who can sign in. Super admin only. An engineering manager does not get this tab. Saving a new squad copies shared Jira field ids from a connected squad and sets the Squad option from a Jira ticket whose Squad label matches the new squad name.

### Help (`/docs`)
This guide inside the app.

## Recommended workflows

### Plan a sprint (EM / Editor / Super Admin)

```mermaid
flowchart LR
  add[Add_or_bulk_insert_stories] --> assign[Assign_people_and_hours]
  assign --> check[Check_Timeline]
  check --> sync[Optional_Jira_push]
```

1. Confirm sprint window (super admin if it must change).
2. Add a task, or use Bulk insertion to paste several. There is no spreadsheet file import or template download. Paste a Jira link on each row you want to sync. Tickets already in Jira can be left there and pulled instead.
3. Fill hours and assignees; set status.
4. Use Timeline to spot overload.
5. EM/Super Admin: **Mark Progress Now**, then choose EM stories only or EM stories and technical tasks. Other stories keep their Cur dates.
6. Push/pull Jira for linked stories as needed.

### Jira sprint on a story (Editor / EM / Super Admin)

1. Select stories on the Dashboard. Use **All** if their sprint has not been read yet.
2. Actions → **Jira sprint** → **Add to sprint** or **Remove from sprint**.
3. Filter the table by Open sprint / No sprint / All.

### Close / archive

Use History after sprint data is snapshotted via the history APIs / flows your team uses when starting a new sprint (**New Sprint** is EM / Super Admin).

## Dates explained

| Label | Meaning |
| --- | --- |
| Estimated | First frozen release estimate for the story |
| UAT | Tracks after Mark Progress |
| Production | Next business day after UAT |

If stories show **Need remark**, an EM/Super Admin should run **Mark Progress Now** after schedule/hours edits. The remark clears for the EM stories you include, and for technical tasks when you include those too.

## Adding a task and syncing Jira

A row you type yourself stays local until it has a Jira link. Pull can also bring the ticket in when it already lives in Jira.

- **Add singular task.** Creates one local row. Choose its type and whether the board shows it on an open sprint or under No sprint. Paste a Jira link afterwards so Push and Pull can sync it. This does not write to Jira. If the board has no open sprint yet, add the row under No sprint and use Pull to load the current sprint.
- **Bulk insertion.** Paste several rows. Put the Jira link in the Link column for each row you want to sync. Tickets already in the open sprint, leftover from a closed sprint, or assigned to the EM with no sprint can be left in Jira and pulled instead.
- **Push to Jira.** Sends the selected rows that already have a Jira link to those tickets. It does not create a ticket and does not change the sprint. Rows with no link are skipped. Discoped never pushes. Push creates or updates one Jira subtask for each BE, FE, and Mobile person on the story (Android, and iOS when Needs iOS is on), even when their hours are 0. That person's hours are written on the subtask. The story's Development estimate is those hours added together, and the Testing estimate is the QC hours. A Technical Task does not get those subtasks; its Development estimate stays on the story. An existing subtask for the same person is updated instead of creating another one.
- **Pull from Jira.** Refreshes the selected rows that have a Jira link, and also adds this squad's tickets that are not on the board: every ticket in the current open sprint, leftover open work from closed sprints (not Done, Production, or In Design), and tickets with no sprint whose Jira assignee is the squad EM. Needs Squad field + option under People → Jira fields. The no-sprint match uses the User Management EM email. New rows get a **Jira sync** tag. Closed-sprint leftovers show under **Sprint → All**. EM backlog tickets show under **Sprint → No sprint**. When the dashboard opens, and again every 3 hours, a banner offers to pull the stories Jira changed and add tickets that are not on the board. Other linked stories stay as they are. Stories edited in the planner are left as they are.
- **Sprint filter.** Open sprint is Jira's active sprint. No sprint is a missing link or a backlog ticket. All also shows closed sprints, future sprints, and linked rows whose sprint has not been read.
- **Jira sprint actions.** Need a Jira link. Add puts the ticket on an open Jira sprint. Remove takes it out of an active or future sprint. A ticket that is only in a closed sprint stays there. If the sprint has not been read, pull first.

## Jira tips

- Story needs a Jira link (or prior sync) for push/pull.
- Assignees must exist on People with a saved Jira account (mapped at Add time).
- Parent PM/QC custom fields are configured under People → Jira fields (super admin). Squad PM emails for the Owner **PM** filter are set in User Management.
- Multiple `[BE]` (or FE/Android/IOS) subtasks under one story are all pulled: hours are summed, every mapped assignee is kept. Push creates one Jira subtask per BE, FE, and Mobile person and writes the Development and Testing estimates on the story.
- Long pull/push result banners **scroll inside** a short box so the dashboard table stays on screen.

## Appearance

On **Sprint Settings**, use **Light** / **Dark**. That is personal to this browser. Dark mode uses a quiet charcoal theme rather than following the laptop automatically after you pick one.
