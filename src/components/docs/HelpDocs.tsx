"use client";

import {
  ADD_SINGULAR_HINT,
  BULK_INSERT_HINT,
  JIRA_SPRINT_ACTION_HINT,
  ZERO_HOUR_TICKETS_HINT,
  PULL_ACTION_HINT,
  PUSH_ACTION_HINT,
  PUSH_CREATES_NOTE,
  SPRINT_FILTER_ALL_HINT,
  SPRINT_FILTER_NONE_HINT,
  SPRINT_FILTER_OPEN_HINT,
} from "@/lib/planner/jiraTaskFlowCopy";

/** What each role can do; one row per action, in the order of docs/USER_GUIDE.md section 2. */
const ROLE_ROWS: Array<{ action: string; reviewer: string; editor: string; em: string; superAdmin: string }> = [
  { action: "See the board, timeline, history", reviewer: "Yes", editor: "Yes", em: "Yes", superAdmin: "Yes" },
  { action: "Edit stories, hours, assignees, status", reviewer: "—", editor: "Yes", em: "Yes", superAdmin: "Yes" },
  { action: "Push / Pull with Jira", reviewer: "—", editor: "Yes", em: "Yes", superAdmin: "Yes" },
  {
    action: "Sprint dates, Start New Sprint, Restore, Mark Progress, buffer hours",
    reviewer: "—",
    editor: "—",
    em: "Yes",
    superAdmin: "Yes",
  },
  { action: "Release order for the squad", reviewer: "—", editor: "—", em: "Yes", superAdmin: "Yes" },
  { action: "Borrow a person from another squad", reviewer: "—", editor: "—", em: "Yes", superAdmin: "Yes" },
  { action: "Edit vacations", reviewer: "—", editor: "Own only", em: "Yes", superAdmin: "Yes" },
  { action: "Delivery report", reviewer: "—", editor: "—", em: "Yes", superAdmin: "Yes" },
  {
    action: "Shared sprint settings, Jira fields, Access Control",
    reviewer: "—",
    editor: "—",
    em: "—",
    superAdmin: "Yes",
  },
  { action: "Switch between squads", reviewer: "—", editor: "—", em: "—", superAdmin: "Yes" },
];

/** Pages in the left banner and what each one is for. */
const PAGES: Array<{ name: string; desc: string }> = [
  { name: "Dashboard", desc: "Stories, hours, assignees, status, dates, Jira push and pull, Start New Sprint." },
  { name: "Capacity", desc: "Each home person's sprint hours: reserved activities by level, days off, planner estimates of stories not in Jira yet, and Jira estimates of the open sprint (development hours for the assignee, testing hours for the QC engineer), also on squads that borrow them. Engineering managers and senior EMs count reserved activities only. Remaining never goes below 0; the rest is over capacity, and 🚩 marks people with nothing left. Refresh from Jira reads the open sprint again; Days off opens the same dialog as My People. People need a level in Access Control to be counted." },
  { name: "Timeline", desc: "Each story's phases on a calendar: FE/BE/Mobile → Integration → QC → Buffer → UAT → Production." },
  { name: "History", desc: "Every archived sprint, recalculated. An EM or super admin can Restore one; the live board is archived first." },
  { name: "Delivery", desc: "What the squad worked on and released in Jira for a date range, with Export to Excel. EM and super admin." },
  { name: "Squad → My People", desc: "Everyone on the squad by title, with each person's capacity (reserved, days off, Jira, hours left, 🚩). An EM can Borrow someone from another squad." },
  { name: "Squad → Vacations", desc: "Month calendar: a colour per person, each vacation one connected bar, the current sprint highlighted, holidays and weekends shaded. Point at a name to see only their days off. Editors edit their own days off; an EM or super admin edits anyone on the squad." },
  {
    name: "Squad → Sprint settings",
    desc: "Six sections, each hidden until you click Show (or Show all): this squad's sprint (dates, hours, release ordering), who's off this sprint, working days, hours and holidays (all squads), mobile apps, story statuses and reserved activities. Each section says whether it is for this squad or all squads, and whether you can edit it or only view it. Everyone sees every section; the super admin edits this sprint's start and end dates, the release ordering and every shared section. When this sprint's working day differs from the shared one, both are shown (the shared one applies from the next sprint, or now when saved with apply now).",
  },
  { name: "Squad → Jira fields", desc: "Super admin: Jira site, project, field ids (hours fields: estimate and actual side by side), issue types left out of Delivery." },
  { name: "Squad → Access Control", desc: "Super admin: squads (name, icon, EM, PMs), people, titles, roles, access on/off. Each squad icon belongs to one squad; icons other squads use are greyed out. No icon = the group avatar 👥. Capacity level per person: super admin, or the EM for people of their own squad. Add / Edit person: Save names any missing field." },
];

/**
 * In-app Help: roles, pages and workflows. Keep it in step with docs/USER_GUIDE.md and README
 * section 6. Diagrams are plain layouts (no Mermaid dependency).
 */
export function HelpDocs() {
  return (
    <div className="mx-auto w-full max-w-4xl space-y-10 pb-10 text-slate-800">
      <header className="space-y-2">
        <h1 className="section-title">Help</h1>
        <p className="text-sm text-slate-600">
          How Sprint Planner works for your role. Full write-ups also live in the repo under{" "}
          <code className="rounded bg-slate-100 px-1 text-[12px]">docs/</code> and the project README.
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-slate-900">Roles & permissions</h2>
        <div className="overflow-x-auto rounded-2xl border border-slate-200">
          <table className="w-full min-w-[36rem] text-left text-[13px]">
            <thead className="bg-slate-100 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-3 py-2">Action</th>
                <th className="px-3 py-2">Reviewer</th>
                <th className="px-3 py-2">Editor</th>
                <th className="px-3 py-2">EM</th>
                <th className="px-3 py-2">Super Admin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {ROLE_ROWS.map((row) => (
                <tr key={row.action}>
                  <td className="px-3 py-2 font-semibold">{row.action}</td>
                  <td className="px-3 py-2">{row.reviewer}</td>
                  <td className="px-3 py-2">{row.editor}</td>
                  <td className="px-3 py-2">{row.em}</td>
                  <td className="px-3 py-2">{row.superAdmin}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[12px] text-slate-500">
          A session opens one squad with one role. The server checks every request again, so a hidden button is
          only a convenience. Access changes sign the person out.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-slate-900">Schedule flow</h2>
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-[12px] font-semibold">
          {[
            "FE / BE / Mobile",
            "Integration",
            "QC",
            "Buffer",
            "UAT",
            "Production",
          ].map((label, index, arr) => (
            <div key={label} className="flex items-center gap-2">
              <span className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-slate-800 shadow-sm">
                {label}
              </span>
              {index < arr.length - 1 ? <span className="text-slate-400" aria-hidden>→</span> : null}
            </div>
          ))}
        </div>
        <p className="text-sm text-slate-600">
          Estimated dates freeze on first valid calculation. Mark Progress Now asks whether to replan EM
          stories only, or EM stories and technical tasks. Other stories keep their Cur dates. EM / Super Admin.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-slate-900">Pages</h2>
        <ul className="grid gap-2 sm:grid-cols-2">
          {PAGES.map((item) => (
            <li
              key={item.name}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 shadow-sm"
            >
              <div className="text-sm font-bold text-slate-900">{item.name}</div>
              <div className="mt-0.5 text-[12px] text-slate-600">{item.desc}</div>
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-slate-900">Planning loop</h2>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-700">
          <li>Confirm sprint window and roster (super admin when changes are needed).</li>
          <li>Add a story, or paste several with Bulk insertion. Then set hours and assignees.</li>
          <li>Check Timeline for overload.</li>
          <li>EM / Super Admin: Mark Progress Now, then choose EM stories only or EM stories and technical tasks.</li>
          <li>
            Push / pull Jira as needed. See <strong>Adding a task and syncing Jira</strong> below. Owner
            filter: tick any mix of EM, Team, and PM (All clears them). A story shows when it matches one
            ticked group. PM means the Jira assignee matches a squad PM email from User Management (same idea
            as EM), or the story’s Product Managers column matches.
          </li>
        </ol>
        <div className="rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3 text-[13px] text-blue-950">
          <strong>Editors:</strong> you can plan the board on your squad, add a story to the open Jira sprint, and remove it from that sprint.
          You cannot run New Sprint, Mark Progress, or buffer edits.
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-slate-900">Adding a task and syncing Jira</h2>
        <p className="text-sm text-slate-700">
          A row you type yourself stays local until it has a Jira link. Pull can also bring the ticket in
          for you when it already lives in Jira.
        </p>
        <ul className="list-disc space-y-2 pl-5 text-sm text-slate-700">
          <li>
            <strong>Add singular task.</strong> {ADD_SINGULAR_HINT} If the board has no open sprint yet, add
            the row under No sprint and use Pull to load the current sprint.
          </li>
          <li>
            <strong>Bulk insertion.</strong> {BULK_INSERT_HINT}
          </li>
          <li>
            <strong>Zero-hour tickets.</strong> {ZERO_HOUR_TICKETS_HINT}
          </li>
          <li>
            <strong>Updates (📝).</strong> Each story has a 📝 Updates button (under its name, next to 💬 Jira comments)
            with its number of updates: a short note on where the story stands (its last touch point), kept in the app,
            not in Jira. Point at the button to read the
            latest one; click it to see them all and add one (up to 280 characters). Anyone signed in to the squad can
            add an update, reviewers too. The writer, the squad&apos;s EM or a super admin can delete one. An open story
            that had updates but none for 5 working days (weekends and public holidays skipped) shows ⚠ and the number
            of days. Sort → Last update puts the oldest update first; the ⚠ No update button shows only those stories.
          </li>
          <li>
            <strong>Blocked sub-tasks.</strong> When Jira has a story&apos;s sub-task in Blocked (as of the last Pull
            or Push), ⛔ N sub-task(s) blocked shows under the story&apos;s status; click it to see which sub-tasks.
            While the squad&apos;s EM (or a super admin) still has to answer, the flag is solid red with Review ›, and
            the dialog asks Make the story Blocked too?: Block story sets the story to Blocked (push it to send it to
            Jira); Keep status keeps it for everyone. The flag stays, and the question comes back only when another
            sub-task gets blocked.
          </li>
          <li>
            <strong>Messages and questions</strong> (for example Remove stories, Pull, Restore a sprint) open as a box
            over the page. Escape, a click outside or Cancel closes it without doing anything.
          </li>
          <li>
            <strong>Push to Jira.</strong> {PUSH_ACTION_HINT} {PUSH_CREATES_NOTE} A Technical Task does not
            get those subtasks; its Development estimate stays on the story. An existing subtask for the same
            person is updated instead of creating another one. Before anything is sent, the app checks each story
            and its sub-tasks in Jira. When a status change needs hours Jira has empty (set by the super admin under
            Squad → Sprint settings → Jira hours fields), a dialog asks for them per story and sub-task: fill every
            box, then Push with these hours (or Cancel). When Jira offers no way to the new status (for example a
            Blocked sub-task), Push stops and nothing is sent: the dialog lists each problem and the statuses Jira
            does offer. Statuses move step by step the way Jira allows, never through Pending Bug Fixes. When a story
            goes to Production or Done, its open sub-tasks go to Done (Production when their workflow has no Done); a
            Closed story closes its sub-tasks. A story&apos;s actual and review hours are the sum of its sub-tasks,
            filled for you. When Jira refuses a change, the result shows Jira&apos;s own reason. A story whose Squad
            field in Jira names another squad is not pushed.
          </li>
          <li>
            <strong>Pull from Jira.</strong> {PULL_ACTION_HINT} Closed-sprint leftovers are not Done,
            Production, or In Design, and they show under Sprint → All. EM backlog tickets show under Sprint
            → No sprint. Needs Squad field + option under People → Jira fields (must match this squad). The
            no-sprint match uses the User Management EM email. New rows get a Jira sync tag. When the
            dashboard opens, and again every 3 hours, a banner offers to pull the stories Jira changed and
            add tickets that are not on the board. Other linked stories stay as they are. Stories edited in
            the planner are left as they are. After Pull all, the banner drops what was pulled. Every story Jira
            returns is read (no 200 limit). The row&apos;s subtask list shows every Jira sub-task: [FE], [BE], [Android]
            and [iOS] ones carry hours and people; any other sub-task has a dashed border and is not counted or
            pushed. In the Pull and Push results, and in the &quot;removed from this board&quot; notice, click a story to
            open it in Jira.
          </li>
          <li>
            <strong>Other squad&apos;s stories.</strong> When the dashboard opens, every 3 hours and on Pull, the app reads
            the Squad field of the board&apos;s Jira stories. A story Jira gives to another squad is removed from this board
            (soft delete) and a message lists it with that squad. A Jira link you type, paste, bulk insert or import is
            checked too: if Jira gives that story to another squad, the link is cleared from the row. If Jira is wrong,
            fix the Squad field in Jira, then pull.
          </li>
          <li>
            <strong>QC not in your people.</strong> When Jira&apos;s QC engineer is not one of this squad&apos;s people (home or
            borrowed), Pull cannot set them on the story: the QC cell shows &quot;Jira: name · not in your people&quot; and the
            Pull message says so. Add or borrow them in My People, then pull again.
          </li>
          <li>
            <strong>Default sort.</strong> Production, Ready for Production, UAT and Staging come first (in that order),
            then Order, status and release date as before.
          </li>
          <li>
            <strong>Estimates.</strong> Click a row&apos;s estimates (or &quot;No estimates&quot;) to edit that row only. A Bug,
            Task or Technical Task added in the planner is edited the same way until it has a Jira link; after that its
            hours come from Jira.
          </li>
          <li>
            <strong>Sprint filter.</strong> Open sprint: {SPRINT_FILTER_OPEN_HINT} No sprint:{" "}
            {SPRINT_FILTER_NONE_HINT} All: {SPRINT_FILTER_ALL_HINT}
          </li>
          <li>
            <strong>Jira sprint actions.</strong> {JIRA_SPRINT_ACTION_HINT}
          </li>
          <li>
            <strong>Messages.</strong> Save status, pull and push results and other messages float in the
            bottom-right corner, so the page never moves. Close one with ×; success messages close on their own.
          </li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-slate-900">People utilization</h2>
        <ul className="list-disc space-y-2 pl-5 text-sm text-slate-700">
          <li>
            My People cards and the person dialog show the same numbers as the Capacity page: sprint hours (working days ×
            hours per day), minus <strong>reserved</strong> activities for the person&apos;s level, <strong>days off</strong>,{" "}
            <strong>planner</strong> estimates of stories Jira does not count yet and <strong>Jira</strong> estimates (managers: reserved activities only; a story is never counted from both). What is left never goes below 0; anything beyond is over capacity,
            and 🚩 means nothing is left. People without a level are not counted. A day off also drops that day&apos;s
            meetings, so it never costs more than one day. The planning day (one per sprint, the first; in a sprint longer than two weeks the day 14 days later is a
            normal working day) has no story work, so what its meetings leave is not free for tasks. <strong>Refresh from Jira</strong> reads the squad&apos;s current sprint again (and it is read
            again by itself after a new sprint starts).
          </li>
          <li>
            On the board, the planning day that opens a sprint is all meetings, so it is not a working day. On the Capacity
            page it counts, and sprint planning fills it.
          </li>
          <li>
            The plan books story work only in the hours each person has left on each day after their reserved activities
            (for example less on the last day, which has the demo and retrospectives). Days off are skipped. People without
            a level keep full days until a level is set.
          </li>
          <li>
            The weekend (Friday and Saturday by default) and the production release times (after 16:00 a release moves to
            10:00 the next working day) are shared settings under Squad → Sprint settings. The planning day is the first working
            day after the weekend, and releases on the last working day before it are flagged.
          </li>
          <li>
            Mobile apps and story statuses are shared lists under Squad → Sprint settings (a super admin edits them). Status
            names match Jira; each status behaves like one of the planner&apos;s statuses for phases and dates.
          </li>
          <li>
            Reserved activities (stand-ups, ceremonies, 1-1s and other recurring work) are one shared list under Squad →
            Sprint (a super admin edits it). Each activity applies to everyone (All) or to the tracks you tick (BE, FE,
            Mobile, QA; any mix). A one-day activity&apos;s day is picked from day buttons (day 1 = the planning day). Each
            level (Junior, Senior, Staff, Engineering manager, Senior engineering manager) has its hours per sprint,
            per working day (every day except the planning day) or per team member, and each activity says which days it
            falls on: the last working day, the planning day, one day you pick (day N of the sprint), each person&apos;s 1-1
            day, every other working day, or spread over the other days. The list and each person&apos;s Reserved breakdown
            are grouped in that order. The squad&apos;s EM picks each person&apos;s 1-1 day under Capacity → 1-1 days (it stays
            from sprint to sprint; default: the last working day of the first week), and the EM&apos;s per-team-member
            hours fall on each member&apos;s day.
            Hours under an hour also show in minutes (0.5 h a day = 30 min a day).
          </li>
          <li>
            <strong>New this sprint</strong> stories (including Next Sprint rows reset to To Do) use full remaining
            hours by status.
          </li>
          <li>
            <strong>Carried from last sprint</strong> stories keep their status; EM confirms remaining dev/QC hours in
            the Start New Sprint wizard.
          </li>
          <li>UAT, Ready for Production, and Production stories are excluded from Taken and hidden in the people modal.</li>
          <li>Timeline replan still drives the Gantt; wizard overrides drive people Taken.</li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-slate-900">Capacity</h2>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-700">
          <li>
            <strong>Super admin, once:</strong> check the reserved activities under Squad → Sprint settings (one list for all
            squads: hours per level, which track, which days).
          </li>
          <li>
            <strong>Super admin or EM:</strong> set each person&apos;s level in Access Control (an EM for people of their
            own squad). People without a level show <em>Needs a level</em> and are not counted. Levels are Junior, Senior, Staff,
            Engineering manager and Senior engineering manager; product managers are left out.
          </li>
          <li>
            Open <strong>Capacity</strong>. <strong>Refresh from Jira</strong> reads every issue of the squad in the open
            sprint (stories, technical tasks, spikes, sub-tasks and other types; not epics) in Ready for Development, To Do,
            In Progress, Ready for Review, In Review (Initial and Final Review), Staging, Ready for Testing, Testing, UAT,
            Ready for Production or Production. Development hours (Development Estimate, else Original Estimate) go to the
            assignee, so a tester&apos;s automation or test-case task counts for the tester; testing hours (Testing Estimate)
            go to the QC engineer. A story with estimated sub-tasks is counted through its sub-tasks. Engineering managers
            and senior EMs count reserved activities only, not Jira. The first visit of a squad reads once by itself.
          </li>
          <li>
            Each row shows reserved hours, days off, planner hours, Jira hours here and on squads that borrow the person, what is left and
            anything over capacity. Above each bar is the time still free (or how far over). Click a person&apos;s Reserved hours to see their hours step by step (sprint, days off, meetings, tasks from the planner and from Jira, hours left) and day by day (each day&apos;s free hours, with Day off, Planning, Last day and 1-1 labels and the weekends greyed in between). Show meetings lists each meeting, grouped and coloured by when it happens, and each day&apos;s meetings; Hide meetings keeps the totals only. Each meeting line says how its time was reached (for example &quot;30 min over 11 days, less 11 min for 4 days off&quot;: a spread activity loses the share of the days off), and one line sums it up: free − tasks = left. A 🚩 and a red row mean nothing is left. <strong>Days off</strong> opens the person&apos;s
            vacation dialog. Only days off inside the current sprint count; later ones show as &quot;+N after this sprint&quot;. When the
            squad&apos;s sprint has ended, a warning links to Start New Sprint on the Dashboard.
          </li>
          <li>
            Borrowed people count on their home squad: their reserved hours and days off are there, and their Jira hours on
            your squad show there as lent.
          </li>
          <li>My People and the person dialog show the same numbers, and the plan books story work only in the hours left each day.</li>
        </ol>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-slate-900">Delivery</h2>
        <p className="text-sm text-slate-700">
          Delivery reads Jira for the squad selected in the sidebar. Super admins and engineering managers
          open this tab. It does not use the planner board or History snapshots.
        </p>
        <ul className="list-disc space-y-2 pl-5 text-sm text-slate-700">
          <li>
            A ticket is listed when the squad worked it or released it inside the dates. One of
            those is enough. Created inside the dates is not enough on its own. An epic is not its own row. Its
            stories, bugs, tasks, and technical tasks are the rows, and the epic name stays under the title. Worked,
            Completed, Released, and In progress are separate flags, so one ticket can count in more than one and still
            counts once in Total. Done is completed. A Bug, Production Bug, Task, Technical Task, or Spike ends at Done, so that day is its release. A subtask is not
            listed when its parent is in this squad. When the parent is another squad, our subtask stays and its
            release date is the parent&apos;s. Production, Released, and Closed count as on production. A Bug, Production Bug, Task, Technical Task, or Spike also counts Done. Click a summary card to show that list. Click <strong>Get report</strong>.
            The page stays locked until the list and flags are ready, with elapsed time and an estimate of the time
            left. A custom range can be at most 1 year. Hover a number to see what it counts. Product backlog that
            never entered a sprint is left out. Automation and design tickets are left out, and so are the issue types saved under People & Jira.
          </li>
          <li>
            Worked means a status change, another change in the ticket&apos;s Jira history, or a sprint inside the dates. A move to Production or Closed by itself
            is not work. Completed means a move to Done or Completed inside the dates. Released means a move to
            Production, Released, or Closed inside the dates. A Bug, Production Bug, Task, Technical Task, or Spike that is still Done uses its Done
            day as the release date. A subtask kept because its parent is another squad uses that parent&apos;s release
            day. Waiting for release means Done, Ready for Production, or STAGING at the end of the dates, except a
            Done Bug, Production Bug, Task, Technical Task, or Spike.
          </li>
          <li>
            <strong>Estimated hours</strong> are the Development and Testing estimate fields. Jira has no review
            estimate, so Review is expected as a share of the development estimate (10% unless the super admin changes
            it under Squad → Sprint settings → Jira hours fields). Estimated total = dev + test + review.
          </li>
          <li>
            <strong>Actual hours</strong>, in the next column, are the Development Actual, Testing Actual and Review
            Time fields (each squad sets their ids under Squad → Jira fields, next to the estimate fields). Actual total = dev + test +
            review. Each row and the totals at the top show the difference: <strong>+N h over</strong> (red) when the
            actual total is above the estimated total, <strong>−N h under</strong> (green) when it is below. The Excel
            has the same columns. An empty field is -, not zero; when a ticket&apos;s own field is empty, its hours are
            the sum of its children in this squad. Logged work (worklogs) is not read.
          </li>
          <li>Durations are calendar days. Export Excel is optional and downloads only when you click it.</li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-slate-900">Data path</h2>
        <pre className="overflow-x-auto rounded-2xl border border-slate-200 bg-slate-900 p-4 text-[11px] leading-relaxed text-slate-100">
{`Sign-in (Jira email + token)
        ↓
Hydrate board  GET /api/board
        ↓
Edit in Dashboard (Zustand)
        ↓
Save           PUT /api/board   →  Neon Postgres`}
        </pre>
      </section>
    </div>
  );
}
