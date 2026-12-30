@AGENTS.md

# Sprint Planner: guide for Claude

Read this first. It holds the owner's working rules, a map of the code, and the fastest safe way to make and ship
a change. Details live in [README.md](README.md) (setup, tables, API list, improvement plan),
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (layers and flows) and [docs/USER_GUIDE.md](docs/USER_GUIDE.md).

---

## 1. Project rules (from the owner, always apply)

**Talking to the owner**

- The owner may write in Arabic or short English. Reply in **English**, and open with a short, corrected restatement
  of the request.
- **Ask, don't decide.** When a choice is the owner's (behaviour, who can see/edit, wording, data), ask with clear
  options. Don't re-ask what section 6 already settles.
- Keep replies short and summarized: what changed, what was checked, what is left. No raw dumps.
- Report honestly: failed checks with the reason, skipped steps as skipped.

**Branches and shipping**

- Work on `staging`. Never commit to `master` directly.
- Each change set, four steps, each waiting for the owner (owner's order, 24 Dec):
  1. Code + quick checks (tsc, eslint, vitest) + README (and user guide / Help when behaviour changes) in the same
     commit; tell the owner it is done and the app is running on http://localhost:3108.
  2. **Ask** to run the full e2e (it runs before the staging push, never after).
  3. **Ask** to push `staging`.
  4. **Ask** to push `master`.
  A change with a new migration can't pass e2e before the push (staging only gets the columns when Vercel deploys
  it): say so at step 2 and ask.
- Production = fast-forward `master` to the tested `staging` commit, only after the owner says so:
  `git merge-base --is-ancestor origin/master <sha> && git push origin <sha>:refs/heads/master`.

**Data and privacy**

- No company data in code, tests, migrations, seeds or docs: no real people's names or emails, company, squad or app
  names, customer data. Use placeholders: `Dev A`, `Tester D`, `ABC-1`, `example.com`. In diagnostics show people as
  initials only.
- No hard-coded settings or connections: squads, Jira site/fields, statuses, apps, hours and holidays come from the
  database (editable in the app).
- Never print or commit secrets or `.env*` values. Never open or use `.env.prod-backup`.
- Never modify or delete existing data (including "cleanup") without the owner's explicit OK. Deletes in the app are
  soft deletes.
- Don't pick values the owner chooses in the UI (e.g. squad icons, reserved activities) and write them to a database.

**Database**

- Never run migrations or destructive SQL by hand, and never on production. The Vercel build runs
  `prisma migrate deploy` (pushing `staging` migrates the staging DB; promoting `master` migrates production).
- A new migration: `prisma/migrations/<yyyymmddhhmmss>_<name>/migration.sql`, idempotent (`IF NOT EXISTS`), no
  company data. Dry-run it on staging inside `BEGIN … ROLLBACK` before pushing.
- `.env.local` points at the **staging** database (the same one Vercel staging uses). Local runs and e2e touch real
  staging data: only create/remove `e2e-` data.

**Jira**

- Jira is live and shared by every squad. **Never** test against it or load-test it. e2e blocks all outgoing network;
  Push/Pull tests use the in-memory fake Jira (`e2e/support/fakeJira.ts`, made-up site `e2e-fake-jira.atlassian.net`).
- Only `src/lib/integrations/jira/` talks to Jira. Everything else goes through `@/lib/tracker` (server) or
  `@/lib/tracker/shared` (browser-safe); ESLint enforces this.

**Processes**

- Keep a dev server running on http://localhost:3108 (`npx next dev -p 3108`, in the background).
- Stop only processes you started.

**Code**

- TypeScript. Preserve business logic and backward compatibility.
- Every exported function gets a short doc comment; every file a header comment.
- Delete code, docs or files that are no longer used when you find them.
- No browser `alert` / `confirm` / `prompt`: use `showAlert` / `showConfirm` / `showPrompt` from `@/lib/ui/appDialog`
  (ESLint `no-alert`).
- Edit narrowly. There is no Prettier config: never reformat a whole file (line width is ~120). Keep each file's
  line endings (mostly LF; `core.autocrlf=true`).

---

## 2. Stack

Next.js 16 (App Router, `--webpack` builds; read `node_modules/next/dist/docs/` before using a Next API), React,
TypeScript, Tailwind v4, Zustand, NextAuth (Jira email + API token sign-in), Prisma 7 with the `pg` adapter on Neon
Postgres, Vitest, Playwright e2e. Hosted on Vercel Hobby (`fra1`); mind function time limits on Jira-heavy routes.

---

## 3. Code map: where to change what

| Area | Files |
| --- | --- |
| Pages | `src/app/<page>/page.tsx`: `/` dashboard, `/capacity`, `/timeline`, `/history`, `/delivery`, `/squad` (tabs: My People, Vacations, Sprint settings, Jira fields, Access Control; ids in `src/lib/ui/squadSection.ts`), `/docs` (Help), `/sign-in`. Old addresses: `/config`, `/resources`, `/jira-settings` redirect to `/squad`; `/user-management` renders the Access Control view |
| API routes | `src/app/api/**/route.ts`. Pattern: `withRoute(name, msg, handler)` + `toErrorResponse` (`src/lib/http/apiError.ts`), `getSessionAccess(await auth())` / `isSuperAdminAccess` (`src/lib/access/server.ts`), Zod body, `PublicError` for user-facing 4xx, squad from the `x-squad-id` header |
| Roles and permissions | `src/lib/access/control.ts` (`sessionCapabilities`: canWrite, canManageSprintLifecycle, canManageUsers…), roles `reviewer · editor · em · super_admin` |
| Board load/save | Client: `src/components/sync/PlannerServerSync.tsx` (debounced save, `baseUpdatedAt`, 409 = reload). Server: `src/lib/authz/squadStorage.ts` + `squadStorage/*`; role guards in `src/lib/planner/sprintLifecycleGuard.ts` |
| Board state | `src/store/usePlannerStore.ts` + `src/store/planner/*` (actions, normalize, persistence); `derive()` reruns the schedule |
| Schedule engine | `src/lib/scheduler/` (pure, no I/O): `engine.ts` + `engine/*`, `calendar.ts` (working days, planning day, windows), `remainingEffort.ts`, `utilization.ts`, `taskStatus.ts` |
| Dashboard table | `src/components/tasks/TaskTable.tsx` (wires state to the view) + `taskTable/*`: hooks `use*.ts` (filters, popups, pull banner, needs push, PM flags), row, header, toolbar, dialogs, Jira push/pull, bulk actions; modals in `src/components/tasks/` |
| Capacity | Numbers: `src/lib/capacity/capacity.ts` (per person, per day), `squadCapacity.ts` (rows, totals, `storyHoursByPerson` for the board), `plannerHours.ts` (planner estimates), `activities.ts` (reserved-activity model). Jira hours: `jiraHoursService.ts`, `jiraHoursStore.ts`, `capacityJiraClient.ts`. UI: `src/components/capacity/*` (`useSquadCapacity` feeds every view) |
| Sprint settings page | `src/components/config/ConfigForm.tsx` + `SettingsSection.tsx` (collapsible sections) + `BoardSettingsForm`, `StoryStatusesForm`, `JiraHoursRulesForm` (J-1), `ReservedActivitiesForm`, `SprintWindowCalendar`, `PublicHolidays` |
| Shared settings | Sprint: `src/lib/planner/sprintSettingsStore.ts`, `src/lib/scheduler/sharedSprintSettings.ts`. Board (apps, statuses): `src/lib/settings/*`. Capacity: `src/lib/capacity/capacitySettingsStore.ts`. Each is one DB row (id 1) + a browser cache client |
| People, homes, borrows, days off | `src/lib/people/index.ts` (person service), `src/lib/planner/personRoster.ts`, `personCapacity.ts`, `vacationAccess.ts`; UI `src/components/resources/*` |
| Access Control | `src/lib/access/*`, UI `src/components/access/*` |
| Jira | `src/lib/integrations/jira/` (client, JQL, push/pull, subtasks, delivery report, capacity hours); facade `src/lib/tracker/*` |
| Updates log, blocked sub-tasks | `src/lib/storyUpdates/*` (rules + store), `/api/board/story-updates`, `/api/board/blocked-ack`, `src/components/tasks/taskTable/useStoryUpdates.ts`, `StoryUpdatesDialog.tsx`, `BlockedSubtasksDialog.tsx` |
| Messages and questions | `src/lib/ui/appDialog.ts` (`showAlert` / `showConfirm` / `showPrompt`), shown by `src/components/layout/AppDialogHost.tsx` |
| History | `src/lib/history/*`, `/api/history`, `/api/board/sprints` (Start New Sprint) |
| Security | `src/proxy.ts`, `src/lib/security/*` (CSP, rate limit, same-origin), `src/lib/logging/*` (redacted logs) |
| Database | `prisma/schema.prisma` (42 models/enums), `src/lib/db/*` (`createPrismaClient` is the only place a client is built; `connectTimeout.ts` gives each DB address 2.5 s) |
| Docs in the app | Help: `src/components/docs/HelpDocs.tsx`; the capacity explainer in `src/components/resources/myPeople/parts.tsx` |
| Tests | Unit next to code (`*.test.ts`). e2e: `e2e/api/*.spec.ts`, `e2e/ui/flows.spec.ts`, helpers `e2e/support/*` |

Not used: `data/*.json` (git-ignored legacy local files), `scripts/*` (one-off DB fixes; ask before running).

**Capacity model in one paragraph.** Remaining = sprint hours − reserved activities (by level and track, placed on
days: last day → planning day → one chosen day → each person's 1-1 day (the EM picks it, `PersonHome.oneToOneDay`;
the EM's per-member hours go on each member's day) → every day → spread) − days off (only those inside the squad's
sprint; a day off also drops that day's meetings) − planner estimates (stories Jira has no hours for yet) − Jira
estimates (open sprint, dev hours to the assignee, testing hours to the QC engineer; lent hours included) − what
meetings leave on the planning day (one per sprint; no story work there). Managers count reserved activities only. Never below 0; the
rest is over capacity; 🚩 when nothing is left.

---

## 4. Commands and checks

```bash
npx tsc --noEmit -p .                                              # typecheck
npx eslint src e2e                                                 # lint
DATABASE_URL=postgresql://x:x@127.0.0.1:1/x DIRECT_URL=x npx vitest run [path]   # unit tests (no DB)
AUTH_SECRET=build-only-dummy npm run e2e -- --build [spec]         # e2e: build + port 3210, staging DB, Jira blocked
```

- e2e creates and removes its own `e2e-` squads/users and restores the shared settings rows. A slow DB link shows up
  as 1-minute timeouts on saves: rerun just those spec files before calling it a bug.
- The pre-commit hook runs `npm run build` (~1–2 min). Commit with
  `AUTH_SECRET=build-only-dummy git commit …`, message ending with the Co-Authored-By line.
- To look at a page: a throwaway `e2e/ui/zz-probe.spec.ts` that signs in (`signIn(context, "admin" | "em" | …)`) and
  saves screenshots to the scratchpad; delete it before committing.
- Read-only DB checks: a small `pg` script run with `.env.local` loaded; print counts or initials, never data or
  secrets.

**Checks by size of change (keep small changes fast):**

| Change | Run |
| --- | --- |
| Text, docs, styling only | `tsc` + `eslint` (the commit hook builds) |
| UI behaviour on one page | + `vitest` for touched modules + the e2e spec that covers the page, or one probe screenshot |
| Logic, API, auth, DB, capacity numbers, Jira code | + full `vitest` + full e2e |
| Before asking to promote to `master` | full e2e once over everything on `staging` that `master` doesn't have yet |

---

## 5. Gotchas

- Squad page sections share one URL (`/squad?tab=…`); the sprint tab id stays `sprint`.
- Settings sections on Sprint settings start hidden; tests click **Show** / **Show all** first.
- Browser-safe code must not import files that import `server-only`.
- `CapacityJiraHours.storyKeys` (JSON) says which stories Jira already counts. A read without it treats every story
  with a Jira key as counted.
- A sprint has one planning day (the first 14-day cycle day inside it; later cycle days in a long sprint are normal
  working days). The board treats it as non-working (no story work); Capacity counts it as a working day whose
  leftover hours are not free for tasks.
- `next dev` rewrites the block in `AGENTS.md`. Commit it as written, don't fight it.

---

## 6. Owner decisions (don't re-ask)

- Roles: everyone sees every Sprint settings section. Super admin edits the shared settings (hours, weekend,
  release times, holidays, apps, statuses, reserved activities) **and the squad's release ordering**. The squad's
  EM starts and ends sprints (Dashboard → Start New Sprint). Adding or removing people is super admin only.
- Shared sprint settings: one set for all squads. On save, the super admin is asked: apply now to every current
  sprint, or from each squad's next sprint.
- Capacity: levels Junior, Senior, Staff, EM, Senior EM (level set by super admin, or the EM for their own squad).
  People without a level are listed but not counted; product managers are left out. Borrowed people count on their
  home squad; borrow-only people stay uncounted. Planner estimates count per story until Jira has hours for it, dev
  and QC hours only, remaining hours.
- Delivery report shows estimate hours and (J-2) the actual hours fields beside them, never worklogs. Estimated total =
  dev + test + review expected (review = a share of the dev estimate, 10% by default, super admin edits it); actual
  total = dev + test + review actual; over shows red. One Jira site for all squads.
- Deletes are soft deletes. Squad ids come from the squad name and never change.
- The story statuses "To Do" and "Discoped" keep their names (A-12 closed).
- J-1: when Push moves a story or sub-task into a status that needs an hours field Jira has empty, a dialog asks for
  those hours and Push sends them with the status change; a story's value is the sum of its sub-tasks' values.
- Jira hours field ids (estimate and actual) are per squad, under Squad → Jira fields. The statuses each field is
  needed for and the review % stay shared (Sprint settings → Jira hours fields).
- Actual hours come from Jira only: the planner doesn't store them, Pull doesn't write them, Delivery reads them.
  Push keeps J-1 (asks for the hours a status change needs, keeps the story totals in step); no other writes (24 Dec).
- Migrations are never squashed.
- Push (29 Dec): a check before Push; any problem (a status Jira offers no way to, a story that can't be checked)
  stops the whole Push with nothing sent. No "Push without hours": every asked hours box must be filled. Story to
  Production or Done: its sub-tasks go to Done (Production when their workflow has no Done); Closed: sub-tasks Closed.
  Status walks never step into Pending Bug Fixes.
- Blocked sub-task (29 Dec; dialog 30 Dec): flag "⛔ N sub-task(s) blocked" by the story's status opens a dialog listing
  them; only the EM (or super admin) answers "Make the story Blocked too?" (Block story / Keep status); Keep counts for
  everyone; the flag stays and the question hides until another sub-task is blocked.
- Messages (30 Dec): no browser pop-ups anywhere; in-app boxes (`showAlert` / `showConfirm` / `showPrompt`).
  "💬 Jira comments" and "📝 Updates" are square buttons on their own line, unlike the round tags; Updates shows
  on every story, even with 0.
- Updates log (29 Dec): in the app, not Jira; anyone signed in to the squad writes (reviewers too), 280 characters;
  the writer, EM or super admin deletes (soft); ⚠ after 5 working days only for open stories that had an update;
  Dashboard "Last update" sort and "No update" filter.
- Zero-hour list leaves out Staging, UAT and Ready for Production (as well as Blocked and Production).

---

## 7. Roadmap

Open items are tracked in README §17 ("Still open", final list of 24 Dec): P-9 (connection pool: needs production
logs), A-9 (`pg` warning: waits on upstream), S-9 rest (`next-auth` stable, `exceljs`), A-13 (empty Delivery `children`
cleanup), A-14 (`vitest.config.mts`), T-10 (Delivery end to end on the fake Jira), plus two owner settings in the app.
Pick from there only when the owner asks; add new open items there, not here.
