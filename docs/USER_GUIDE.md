# User guide

How to use Sprint Planner, by role. The in-app **Help** page (`/docs`) covers the same ground.

---

## 1. Signing in

1. Open the app and enter your company email.
2. Paste your **Jira API key**. Create one at Atlassian: Account settings → Security → API tokens.
3. Pick the squad you want to open. You only see squads you have access to.
4. You stay signed in for up to 7 days of use. Signing out deletes your stored Jira key.

If you cannot sign in, ask the super admin to check that you are on a squad and that your access is turned on.

---

## 2. What each role can do

| Action | Reviewer | Editor | EM | Super admin |
| --- | --- | --- | --- | --- |
| See the board, timeline, history | ✅ | ✅ | ✅ | ✅ |
| Edit stories, hours, assignees, status | — | ✅ | ✅ | ✅ |
| Push / Pull with Jira | — | ✅ | ✅ | ✅ |
| Sprint dates, Start New Sprint, Restore, Mark Progress, buffer hours | — | — | ✅ | ✅ |
| Release order for the squad | — | — | ✅ | ✅ |
| Borrow a person from another squad | — | — | ✅ | ✅ |
| Edit vacations | — | Own only | ✅ | ✅ |
| Delivery report | — | — | ✅ | ✅ |
| Shared sprint settings, Jira fields, Access Control | — | — | — | ✅ |
| Switch between squads | — | — | — | ✅ |

---

## 3. The board (Dashboard)

- **Add stories:** one at a time, or paste many rows at once.
- **Hours and people:** enter hours per discipline (BE, FE, Android, iOS, Integration, QC). Pick who works on it. Hours are split between the people you pick.
- **Dates:** the app calculates each story's Estimated, UAT and Production dates from hours, people, capacity and the calendar. You don't type dates.
- **Order:** set the priority (PO order) and release groups. The schedule follows that order.
- **Status:** changing the status moves the story back to the right phase (for example, back to development after a failed test).
- **Jira comments:** the **💬 Jira comments** button under the story name; comments and @mentions are stored on the Jira issue.
- **Filters and bulk actions:** filter by status, issue type, owner, Jira sprint or text, and change many stories at once.
- **Default sort:** Production, Ready for Production, UAT and Staging come first (in that order), then Order, status and release date.
- **Estimates:** click a row's estimates (or "No estimates") to edit that row only; **Show estimations** opens them for every row. A Bug, Task or Technical Task added in the planner is edited the same way until it has a Jira link (then its hours come from Jira).
- **Needs push:** hover the chip for a short summary (what changed, a few stories, "+N more").
- **Updates (📝):** a short note on where a story stands (its last touch point), kept in the app, not in Jira. The **📝 Updates** button (under the story name, next to 💬 Jira comments) shows the number of updates; point at it to read the latest, click it to see all and add one (up to 280 characters). Anyone signed in to the squad can add one, reviewers too; the writer, the EM or a super admin can delete one. An open story that had updates but none for **5 working days** (weekends and public holidays skipped) shows **⚠ N days**. **Sort → Last update** puts the oldest update first (stories with none last); the **⚠ No update** button shows only the stories with the warning. Example: "Waiting on the API team, back tomorrow" written on Sunday shows ⚠ 5 days the next Sunday (Friday–Saturday weekend).
- **Blocked sub-tasks:** when Jira has a sub-task in Blocked (as of the last Pull or Push), **⛔ N sub-task(s) blocked** shows under the story's status. Click it to see which sub-tasks (key, role, assignee). While the squad's EM (or a super admin) still has to answer, the flag is solid red with **Review ›**, and the dialog asks **Make the story Blocked too?**: **Block story** sets the story to Blocked (push to send it); **Keep status** keeps it for everyone. The flag stays; the question comes back only when another sub-task gets blocked.
- **Messages and questions** (for example Remove stories, Pull, Restore a sprint) open as a box over the page. Escape, a click outside or **Cancel** closes it without doing anything.
- **Zero-hour tickets** (Tasks menu): every story of the squad, in any sprint, whose development or testing estimate is missing or 0, and every open sub-task with missing or 0 hours, grouped by story (sub-tasks under their story). A tag marks stories outside the open sprint. Blocked, Staging, UAT, Ready for Production, Production and finished tickets are left out. **Copy links** copies them in that order.

Changes save automatically. If someone else saved first, the board reloads with their changes.

Messages (saving, Jira pull and push results, "Saved", errors) float in the bottom-right corner, so the page never moves. Close one with ×; success messages close on their own.

---

## 4. Working with Jira

| Action | What happens |
| --- | --- |
| **Pull** | Reads the story from Jira (status, sprint, assignee, sub-tasks). The row's **N subtasks** list shows every sub-task Jira has: [FE], [BE], [Android] and [iOS] ones carry hours and people; any other sub-task (for example "[QC] Test cases") shows with a dashed border and is not counted in hours or pushed |
| **Push** | Creates or updates one Jira sub-task per person and role, with the estimate hours. Before pushing, the app checks whether Jira changed, and you can pull first. Before anything is sent, the app checks each story and its sub-tasks in Jira. When a status change needs hours Jira has empty (set under Sprint settings → Jira hours fields), a dialog asks for them per story and sub-task: fill every box, then **Push with these hours** (or **Cancel**). When Jira offers no way to the new status (for example a Blocked sub-task), **Push stops and nothing is sent**: the dialog lists each problem with the statuses Jira does offer. Statuses move step by step the way Jira allows, never through Pending Bug Fixes. When a story goes to Production or Done, its open sub-tasks go to **Done** (Production when their workflow has no Done); a Closed story closes its sub-tasks. A story's actual and review hours are the sum of its sub-tasks, filled for you. When Jira refuses a change, the result shows Jira's own reason. A story whose Squad field names another squad is not pushed |
| **Actions → Pull** (whole board) | Also finds stories that are not on the board yet: the open Jira sprint, leftovers from closed sprints, and EM stories with no sprint. Every story Jira returns is read (no 200 limit) |
| **Add to sprint / Remove from sprint** | Moves the selected issues into the open Jira sprint or back to the backlog |
| **Other squad's stories** | When the Dashboard opens, every 3 hours and on Pull, the app reads the Squad field of the board's Jira stories. A story Jira gives to another squad is removed from this board (soft delete) and a message lists it with that squad. A Jira link you type, paste, bulk insert or import is checked too: if the story belongs to another squad, the link is cleared from the row. If Jira is wrong, fix the Squad field in Jira and pull |
| **QC not in your people** | When Jira's QC engineer is not one of this squad's people (home or borrowed), Pull cannot set them: the story's QC cell shows "Jira: name · not in your people" and the Pull message says to add or borrow them in My People, then pull again |

In the Pull and Push results (errors, warnings and info) and in the "stories removed from this board" notice, click a story to open it in Jira.

After **Pull all**, the "Jira has changes" banner drops the stories that were pulled and the tickets now on the board.

Push writes real Jira tickets, including from the staging site.

---

## 5. Squad pages

**Squad** in the sidebar opens its list of pages; nothing opens until you pick one.

| Tab | What it shows |
| --- | --- |
| **My People** | Everyone on the squad by title, with capacity and load. Borrowed people appear at the bottom. EMs can **Borrow** someone from another squad |
| **Vacations** | Month calendar: each person has a pale colour and each vacation is one connected bar; the current sprint is highlighted (blue band), public holidays are shaded blue, weekends are greyed out like disabled days, and today is circled. Point at a name to see only their days off; click a bar or name to edit. Vacations reduce that person's capacity |
| **Sprint settings** | This squad's sprint (dates, release order; a super admin can change the start and end dates here) and the **shared** settings: hours per day, workday start, sprint length, public holidays. When this sprint's working day differs from the shared one, both are shown: the shared one applies from the next sprint, or now when a super admin saves the shared settings with **apply now** |
| **Jira fields** | Super admin: Jira site, project, field ids, issue types left out of Delivery. **Hours fields** shows the **Estimate** fields (Development, Testing) and the **Actual** fields (Development Actual, Testing Actual, Review Time) side by side; **Story fields** holds QC engineer, product manager and branch |
| **Access Control** | Super admin: squads, people, titles, roles, access on/off. **Add** or **Edit** a squad to pick its icon from a fixed set; each icon belongs to one squad, so icons other squads use are greyed out. A squad with no icon shows the group avatar 👥. **Add person** / **Edit person**: pressing **Save** with something missing names what to fill in (email, Jira name, title, home or follow-up squad, or the Jira account to pick) |

---

## 6. Running a sprint (EM)

1. **Start New Sprint** on the Dashboard: pick the start date (and a custom end date if needed), and set the remaining hours for unfinished stories.
2. The app archives the old sprint to **History**, applies the shared settings, carries unfinished stories over, and gives **everyone** the sprint's full capacity.
3. Use **Mark Progress Now** to freeze the Estimated dates for the sprint.
4. To go back to an older sprint, open **History** and click **Restore**. The current board is archived first, so nothing is lost.

**Capacity:** hours per day × working days, minus reserved activities (by level), days off, planner estimates and Jira estimates (engineering managers and senior EMs: reserved activities only). Planner estimates count as soon as a story is estimated in the planner (development hours shared by that part's developers, QC hours by the QC engineers, remaining hours after Mark progress; not integration or buffer); once Jira has hours of a kind for the story, those come from Jira instead, so a story is never counted twice. The Capacity page, the My People cards and the person dialog all show the same numbers: what is left, anything over capacity, and 🚩 when nothing is left. People without a level (Access Control) are not counted. A day off also drops that day's meetings, so it never costs more than one day; the vacation dialog shows the days in this sprint and the whole vacation (weekends and holidays not counted, the planning day counted). The planning day (one per sprint: the first day, with the Sprint planning meeting; in a sprint longer than two weeks the day 14 days later is a normal working day) counts as a working day on the Capacity page, but the board books no story work on it, so what its meetings leave is not free for tasks: Capacity shows it as "Planning day, no story work" and takes it off what is left. The plan books each person's story work only in the hours left on each day after their reserved activities, and skips their days off; people without a level keep full days. A person lent to other squads loses the lent hours on their home board; a borrowed person gets only the hours your squad was given (when set) and their home squad's days off are skipped. Someone off the whole sprint is not flagged. Only days off inside the squad's current sprint count: days off after it show under the person's Days off as "+N after this sprint" (hover for the dates) and count once a new sprint covers them. When the squad's sprint has ended, Capacity shows a warning with a link to **Start New Sprint** on the Dashboard.

---

## 7. Shared sprint settings (super admin)

Open **Squad → Sprint settings**, click **Show** on **Working days, hours and holidays**, change hours per day, workday start, normal sprint length or public holidays, and click **Save**. The app asks:

- **Now:** update every squad's current sprint.
- **From each squad's next sprint:** each squad gets the new values when its EM starts the next sprint.

Public holidays are one calendar for all squads. A sprint only counts the holidays inside its own dates.

**Jira hours fields.** Jira won't move a story or sub-task into some statuses while an hours field is empty. Each squad's Jira field ids (`customfield_…`) for the estimate and actual hours are set under **Squad → Jira fields → Hours fields**. Under **Squad → Sprint settings → Jira hours fields** (all squads), tick the statuses each field is needed for and click **Save Jira hours**. Until something is ticked, Push asks for nothing. The same section holds **Expected review time** (default 10% of the development estimate), which the Delivery report uses because Jira has no review estimate field.

---

## 8. Capacity

1. **Super admin, once:** check the reserved activities under **Squad → Sprint settings** (one list for all squads: hours per level, which tracks, which days). Each activity applies to everyone (**All**) or to the tracks you tick (BE, FE, Mobile, QA; any mix). Activities are grouped by when they happen: last working day, planning day, one day you pick (day buttons, day 1 = the planning day), each person's own 1-1 day (see step 5), every working day, or spread over the sprint. Hours under an hour also show in minutes (0.5 h a day = 30 min a day). Pick **per day** for something that happens every day (a 30-minute break is 0.5 h per day, not per sprint); a **spread** activity loses the share of the person's days off.
2. **Super admin or EM:** set each person's **level** in **Access Control** (an EM for people of their own squad). People without a level show *Needs a level* and are not counted. Levels: Junior, Senior, Staff, Engineering manager, Senior engineering manager; product managers are left out.
3. Open **Capacity** and click **Refresh from Jira**. It reads every issue of the squad in the open sprint (stories, technical tasks, spikes, sub-tasks and other types; not epics) in Ready for Development, To Do, In Progress, Ready for Review, In Review (Initial and Final Review), Staging, Ready for Testing, Testing, UAT, Ready for Production or Production. Development hours (Development Estimate, else Original Estimate) go to the assignee, so a tester's automation or test-case task counts for the tester; testing hours (Testing Estimate) go to the QC engineer. A story with estimated sub-tasks is counted through its sub-tasks. Engineering managers and senior EMs count reserved activities only. The first visit of a squad reads once by itself.
4. Each row shows reserved hours, days off, planner hours (stories not in Jira yet), Jira hours (here and on squads that borrow the person), what is left and anything over capacity. Above each bar is the time still free, or how far over. Click a person's **Reserved** hours (Capacity table or My People) to see their hours **step by step** (sprint → days off → days worked → each meeting and when it happens → tasks from the planner, with the stories → tasks from Jira → hours left) and **day by day** (each working day with its free hours and a bar of meetings vs. free time; Day off, Planning, Last day and 1-1 days are labelled, and the weekends between show as grey rows). **Show meetings** lists each meeting by when it happens (each group has its own colour) and adds each day's meetings; **Hide meetings** keeps only the totals. Each meeting line says how its time was reached (e.g. "30 min over 11 days, less 11 min for 4 days off"), and one line sums it up: free − tasks (planner + Jira) = left. Meetings on a day off are not counted: the day counts once, under Days off. 🚩 and a red row mean nothing is left. **Days off** opens the vacation dialog.
5. **EM or super admin: 1-1 days.** When an activity is set to **Each person's 1-1 day**, Capacity shows a **1-1 days** box: pick each person's day (Day 1 = the first working day). It stays the same day number every sprint; without a pick it is the last working day of the sprint's first week. Each person's 1-1 falls on their day, and the EM's time for 1-1s (per team member) on each member's day.
6. Borrowed people count on their home squad: their reserved hours and days off are there, and their Jira hours on your squad show there as lent.

My People and the person dialog show the same numbers, and the plan books story work only in the hours left each day.

---

## 9. Delivery report (EM, super admin)

Pick a date range and click **Get report**. The report reads Jira for what was delivered, and you can filter it and **Export to Excel**.

Each ticket shows two hour columns, and the totals at the top and the Excel show the same:

- **Estimated hours:** Dev and Test are the estimate fields. Jira has no review estimate, so **Review** is expected as a share of the development estimate (10% by default; the super admin changes it under **Squad → Sprint settings → Jira hours fields → Expected review time**). Total = dev + test + review.
- **Actual hours:** Dev, Test and Review are the Development Actual, Testing Actual and Review Time fields (each squad sets their ids under **Squad → Jira fields**, next to the estimate fields). Total = dev + test + review, with the difference from the estimated total: **+N h over** in red, **−N h under** in green.

An empty field shows -, not zero. When a ticket's own field is empty, its hours are the sum of its children in this squad. Logged work (worklogs) is not read.

---

## 10. Appearance

Switch between light and dark in the sidebar.
