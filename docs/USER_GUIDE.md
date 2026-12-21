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
- **Comments:** comments and @mentions are stored on the Jira issue.
- **Filters and bulk actions:** filter by status, issue type, owner, Jira sprint or text, and change many stories at once.

Changes save automatically. If someone else saved first, the board reloads with their changes.

Messages (saving, Jira pull and push results, "Saved", errors) float in the bottom-right corner, so the page never moves. Close one with ×; success messages close on their own.

---

## 4. Working with Jira

| Action | What happens |
| --- | --- |
| **Pull** | Reads the story from Jira (status, sprint, assignee, sub-tasks) |
| **Push** | Creates or updates one Jira sub-task per person and role, with the estimate hours. Before pushing, the app checks whether Jira changed, and you can pull first |
| **Actions → Pull** (whole board) | Also finds stories that are not on the board yet: the open Jira sprint, leftovers from closed sprints, and EM stories with no sprint |
| **Add to sprint / Remove from sprint** | Moves the selected issues into the open Jira sprint or back to the backlog |

Push writes real Jira tickets, including from the staging site.

---

## 5. Squad pages

| Tab | What it shows |
| --- | --- |
| **My People** | Everyone on the squad by title, with capacity and load. Borrowed people appear at the bottom. EMs can **Borrow** someone from another squad |
| **Vacations** | Month calendar: each person has a colour and each vacation is one connected bar; the current sprint is highlighted (blue band), public holidays and weekends are shaded, and today is circled. Point at a name to see only their days off; click a bar or name to edit. Vacations reduce that person's capacity |
| **Sprint** | This squad's sprint (dates, release order) and the **shared** settings: hours per day, development hours per day, workday start, sprint length, public holidays |
| **Jira fields** | Super admin: Jira site, project, field ids, issue types left out of Delivery |
| **Access Control** | Super admin: squads, people, titles, roles, access on/off. **Add** or **Edit** a squad to pick its icon from a fixed set; each icon belongs to one squad, so icons other squads use are greyed out. A squad with no icon shows the group avatar 👥 |

---

## 6. Running a sprint (EM)

1. **Start New Sprint** on the Dashboard: pick the start date (and a custom end date if needed), and set the remaining hours for unfinished stories.
2. The app archives the old sprint to **History**, applies the shared settings, carries unfinished stories over, and gives **everyone** the sprint's full capacity.
3. Use **Mark Progress Now** to freeze the Estimated dates for the sprint.
4. To go back to an older sprint, open **History** and click **Restore**. The current board is archived first, so nothing is lost.

**Capacity:** hours per day × working days, minus reserved activities (by level), days off, planner estimates and Jira estimates (engineering managers and senior EMs: reserved activities only). Planner estimates count as soon as a story is estimated in the planner (development hours shared by that part's developers, QC hours by the QC engineers, remaining hours after Mark progress; not integration or buffer); once Jira has hours of a kind for the story, those come from Jira instead, so a story is never counted twice. The Capacity page, the My People cards and the person dialog all show the same numbers: what is left, anything over capacity, and 🚩 when nothing is left. People without a level (Access Control) are not counted. A day off also drops that day's meetings, so it never costs more than one day; the vacation dialog shows the days in this sprint and the whole vacation (weekends and holidays not counted, the planning day counted). Planning days (every 14 days from the planning date, so a 4-week sprint has two) count as working days on the Capacity page, but the board books no story work on them, so what their meetings leave is not free for tasks: Capacity shows it as "Planning day, no story work" and takes it off what is left. The plan books each person's story work only in the hours left on each day after their reserved activities, and skips their days off; people without a level keep full days. A person lent to other squads loses the lent hours on their home board; a borrowed person gets only the hours your squad was given (when set) and their home squad's days off are skipped. Someone off the whole sprint is not flagged. Only days off inside the squad's current sprint count: days off after it show under the person's Days off as "+N after this sprint" (hover for the dates) and count once a new sprint covers them. When the squad's sprint has ended, Capacity shows a warning with a link to **Start New Sprint** on the Dashboard.

---

## 7. Shared sprint settings (super admin)

Open **Squad → Sprint settings**, click **Show** on **Working days, hours and holidays**, change hours per day, workday start, normal sprint length or public holidays, and click **Save**. The app asks:

- **Now:** update every squad's current sprint.
- **From each squad's next sprint:** each squad gets the new values when its EM starts the next sprint.

Public holidays are one calendar for all squads. A sprint only counts the holidays inside its own dates.

---

## 8. Capacity

1. **Super admin, once:** check the reserved activities under **Squad → Sprint settings** (one list for all squads: hours per level, which track, which days). Activities are grouped by when they happen: last working day, planning day, one day you pick (day N of the sprint, e.g. a 1-1), every working day, or spread over the sprint. Hours under an hour also show in minutes (0.5 h a day = 30 min a day).
2. **Super admin or EM:** set each person's **level** in **Access Control** (an EM for people of their own squad). People without a level show *Needs a level* and are not counted. Levels: Junior, Senior, Staff, Engineering manager, Senior engineering manager; product managers are left out.
3. Open **Capacity** and click **Refresh from Jira**. It reads every issue of the squad in the open sprint (stories, technical tasks, spikes, sub-tasks and other types; not epics) in Ready for Development, To Do, In Progress, Ready for Review, In Review (Initial and Final Review), Staging, Ready for Testing, Testing, UAT, Ready for Production or Production. Development hours (Development Estimate, else Original Estimate) go to the assignee, so a tester's automation or test-case task counts for the tester; testing hours (Testing Estimate) go to the QC engineer. A story with estimated sub-tasks is counted through its sub-tasks. Engineering managers and senior EMs count reserved activities only. The first visit of a squad reads once by itself.
4. Each row shows reserved hours, days off, planner hours (stories not in Jira yet), Jira hours (here and on squads that borrow the person), what is left and anything over capacity. Above each bar is the time still free, or how far over. Click a person's **Reserved** hours (Capacity table or My People) to see their hours **step by step** (sprint → days off → days worked → each meeting and when it happens → tasks from the planner, with the stories → tasks from Jira → hours left) and **day by day** (each working day's meetings and the hours free for tasks; days off are shaded). Meetings on a day off are not counted: the day counts once, under Days off. 🚩 and a red row mean nothing is left. **Days off** opens the vacation dialog.
5. Borrowed people count on their home squad: their reserved hours and days off are there, and their Jira hours on your squad show there as lent.

My People and the person dialog show the same numbers, and the plan books story work only in the hours left each day.

---

## 9. Delivery report (EM, super admin)

Pick a date range and click **Get report**. The report reads Jira for what was delivered, and you can filter it and **Export to Excel**.

---

## 10. Appearance

Switch between light and dark in the sidebar.
