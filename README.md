# Sprint Planner

A web app for planning engineering sprints across several squads. It turns each story's estimated hours (Backend, Frontend, Mobile, Integration, QC, Buffer) and each person's capacity into a day-by-day schedule. For every story it shows an **Estimated**, a **UAT** and a **Production** date, and it keeps the plan in step with **Jira Cloud** (pull stories in, push sub-tasks and estimates out).

| Who | What they get |
| --- | --- |
| Engineering managers (EM) | A live plan of who is working on what, when each story will reach UAT and Production, how loaded each person is, and a Delivery report |
| Engineers (editors) | Their squad's board: hours, assignees, status, comments |
| Reviewers | A read-only view of the plan |
| Super admin | Squads, people, access, shared sprint settings, Jira connection |

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (how the code works) · [docs/USER_GUIDE.md](docs/USER_GUIDE.md) (how to use the app) · in-app **Help** at `/docs`.

---

## Contents

1. [Tech stack](#1-tech-stack)
2. [Run it locally](#2-run-it-locally)
3. [Environment variables](#3-environment-variables)
4. [Database](#4-database)
5. [Hosting, branches and deploys](#5-hosting-branches-and-deploys)
6. [Features and UI map](#6-features-and-ui-map)
7. [Authentication and authorization](#7-authentication-and-authorization)
8. [Architecture](#8-architecture)
9. [Code structure](#9-code-structure)
10. [Main flows](#10-main-flows)
11. [API reference](#11-api-reference)
12. [Errors](#12-errors)
13. [Security](#13-security)
14. [Jira integration](#14-jira-integration)
15. [Testing and quality checks](#15-testing-and-quality-checks)
16. [Source map: where to find things](#16-source-map-where-to-find-things)
17. [Improvement plan](#17-improvement-plan)

---

## 1. Tech stack

| Layer | Technology |
| --- | --- |
| Language | TypeScript 5 |
| Framework | Next.js 16 (App Router, run with `--webpack`) |
| UI | React 19, Tailwind CSS 4 |
| Client state | Zustand 5 (with `persist` to localStorage) |
| Auth | NextAuth (Auth.js) v5 beta, JWT sessions, Credentials provider |
| Validation | Zod 4 |
| Database | PostgreSQL on Neon, through Prisma 7 (`pg` driver adapter; connection settings in `prisma.config.ts`, client built in `src/lib/db/createPrismaClient.ts`) |
| Dates | date-fns 4 |
| Excel export | exceljs |
| Tests | Vitest 4 |
| Lint | ESLint 9 (`eslint-config-next`) |
| Git hooks | Husky: the pre-commit hook runs `npm run build` |
| Hosting | Vercel (Frankfurt region) |

---

## 2. Run it locally

You need Node.js 20+ and a PostgreSQL database. A Neon branch is the easiest; use the **staging** branch, never production.

```bash
npm install                     # also runs prisma generate
cp .env.example .env.local      # then fill in the values (section 3)
npm run prisma:deploy           # apply migrations to the database in .env.local
npm run dev                     # http://localhost:3000
```

First boot on an empty database: set `ALLOW_REGISTRY_BOOTSTRAP=1` and put your email in `AUTH_SUPER_ADMIN_EMAIL`. Sign in with that email and your Jira API key, then create squads and people under **Squad → Access Control**.

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` / `npm start` | Production build (`prisma generate` + `next build`) and serve |
| `npm test` | Vitest, all tests |
| `npm run e2e` | End-to-end tests (API + browser) on the test database, Jira blocked (section 15) |
| `npm run e2e:load` | Load and stress test on the test database (section 15) |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run prisma:deploy` | Apply pending migrations (uses `.env.local`) |
| `npm run prisma:migrate` | Create a migration in development. Never point this at production |
| `npm run db:seed` | One-time import from `data/*.json` (needs `--confirm-seed` / `ALLOW_DB_SEED=1`) |
| `npm run db:realign-homes`, `npm run db:link-person-identity` | One-off data repair scripts in `scripts/` |

Tests do not need a real database. Run them with a dummy URL:

```bash
DATABASE_URL=postgresql://x:x@127.0.0.1:1/x DIRECT_URL=postgresql://x:x@127.0.0.1:1/x npm test
```

---

## 3. Environment variables

Values are never committed. `.env*` is git-ignored, except `.env.example`.

| Name | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Pooled Postgres connection, used by the app. On the Neon pooler the app opens at most 5 connections per server instance; `connection_limit=N` in the URL changes that |
| `DIRECT_URL` | Yes | Direct (unpooled) connection, used by migrations (`prisma.config.ts`) and registry writes |
| `AUTH_SECRET` | Yes | Signs and encrypts session JWTs. The production build fails without it |
| `AUTH_ALLOWED_EMAIL_DOMAIN` | Yes in production (unless set in the app settings) | Only emails on this domain can sign in |
| `NEXT_PUBLIC_AUTH_ALLOWED_EMAIL_DOMAIN` | Recommended | The same domain, shown on the sign-in page |
| `AUTH_SUPER_ADMIN_EMAIL` | First boot | Break-glass super admin email(s), comma-separated |
| `ALLOW_REGISTRY_BOOTSTRAP` | First boot | `1` lets the app create the first registry on an empty database |
| `DEFAULT_SQUAD_ID` | Optional | Squad used for a row that has none, while it names an existing squad. Not set (or an id that no longer exists): the first visible squad. There is no built-in squad id in the code |
| `JIRA_TOKEN_ENCRYPTION_KEY` | Recommended | Separate key for encrypting stored Jira tokens. Falls back to `AUTH_SECRET`. Safe to set at any time: tokens saved under the old key are still read and re-encrypted on next use |
| `JIRA_TOKEN_ENCRYPTION_KEY_PREVIOUS` | Only while rotating | The key being replaced. Set it to the old value when changing `JIRA_TOKEN_ENCRYPTION_KEY`; remove it after 14 days (every token is then re-encrypted or expired) |
| `AUTH_URL` | Optional | Public app URL in production |
| `ALLOW_DB_SEED` | Scripts only | Allows `prisma/seed.ts` to run |

Jira settings (site URL, project key, custom field ids, assignee map) live in the **database**, edited by the super admin under **Squad → Jira fields**. They are not env variables.

---

## 4. Database

PostgreSQL on **Neon**, with one project and two branches:

| Neon branch | Used by |
| --- | --- |
| `production` (default) | The live app (Vercel Production) |
| `staging` | Local development and Vercel Preview for the `staging` git branch |

Prisma schema: [prisma/schema.prisma](prisma/schema.prisma). Migrations: [prisma/migrations/](prisma/migrations/) (50 so far, oldest `20260801130000_init`).

### Tables

| Table | Key | What it stores |
| --- | --- | --- |
| `AppConfig` | `id = 1` | App-wide settings (allowed email domain) |
| `SprintSettings` | `id = 1` | Shared sprint settings: hours per day, development hours per day, workday start, sprint length, default release order |
| `CapacitySettings` | `id = 1` | Shared reserved activities for the Capacity page (super admin): name, group, applies-to track, which days, notes, hours per level (per sprint, per working day or per team member). The migration seeds a generic default list; shape in `src/lib/capacity/activities.ts` |
| `CapacityJiraHours` | `squadId` | Last read of the squad's open-sprint Jira hours per Jira account (plus unassigned hours, sub-task count, the stories with development / testing hours in Jira, time of the read). A cache: deleting it only means Jira is read again |
| `PublicHoliday` | `date` | Company-wide public holidays (one calendar for all squads) |
| `Squad` | `id` | A squad: name, EM email, PM emails, hidden flag. The id comes from the name when the squad is created (`Payment App` → `payment-app`, `-2` when taken; `src/lib/access/squadId.ts`) and never changes. Migration `20261214130000_squad_ids_from_names` gave the older `squad-N` squads ids from their names |
| `User` | `id` | A person's profile: email, role, home squad, Jira account id and name, title, capacity level (Junior, Senior, Staff, Engineering manager, Senior engineering manager; empty = needs a level), access on/off, soft delete |
| `SquadAccount` | `id` | A person's role on a squad (one row per person per squad) |
| `SessionVersion` | `email` | Bumped to sign a person out everywhere |
| `JiraAccount` | `email` | Jira account id and the **encrypted** Jira API token |
| `SprintConfig` | `squadId` | A squad's current sprint: start/end dates, planning day, hours per day, release strategy. Its `updatedAt` is the board version used for conflict checks |
| `SquadHoliday` | `squadId + date` | Holidays applied to a squad's current sprint |
| `PlannerMeta` | `squadId` | Board state: progress snapshots, rules version |
| `TaskEstimatedBaseline` | `squadId + taskId` | Frozen "Estimated" release dates |
| `TaskNeedRemark` | `squadId + taskId` | Stories flagged "Need remark" |
| `DashboardTaskOrder` | `squadId + taskId` | Story order on the dashboard |
| `Task` | `id` | A story: status, hours per discipline, remaining hours, priority, release group, Jira sprint info, board `position` |
| `TaskAssignee` | `id` | Who works on a story, per role (FE, BE, Android, iOS, QC, PM) |
| `TaskTag` | `id` | Tags on a story |
| `TaskJiraLink` | `taskId` | The story's Jira issue key and last synced values; `otherSubtasks` (JSON) lists its Jira sub-tasks without a role tag (listed only, never counted or pushed) |
| `TaskJiraSubtask` | `id` | Jira sub-tasks created for the story (one per person and role) |
| `Resource` | `id` | A person on a squad's board, with capacity hours and board `position` |
| `SquadJiraConfig` | `squadId` | A squad's Jira site, project and field ids (hours fields: estimate and actual) |
| `JiraAssigneeMap` | `id` | Board name → Jira account id |
| `PersonHome` | `jiraAccountId` | A person's home squad, and their 1-1 day there (`oneToOneDay`: working day number of the sprint set by the squad's EM; null = the last working day of the first week) |
| `PersonBorrow` | `id` | A person borrowed by another squad |
| `PersonVacation` | `id` | A person's vacation dates |
| `StoryUpdate` | `id` | Updates log: a short note (up to 280 characters) on a story, its writer and time; soft delete (`deletedAt`, `deletedBy`). `taskId` has no foreign key, so an update outlives a story removed from the board |
| `StoryBlockedAck` | `squadId + taskId` | The EM's **Keep status** answer to "Make the story Blocked too?": the blocked sub-task keys it covered, who answered and when |
| `SprintHistory` | `id` | Archived sprints (full JSON snapshot of tasks, people and settings). Never pruned |
| `RateLimitBucket` | `key` | Shared sign-in rate-limit counters. `key` is a SHA-256 hash; expired rows are cleaned up automatically |

### Diagram

```mermaid
erDiagram
    Squad ||--o{ User : "home squad"
    Squad ||--o{ SquadAccount : "roles"
    Squad ||--o| SprintConfig : "current sprint"
    Squad ||--o| PlannerMeta : "board state"
    Squad ||--o{ SquadHoliday : "holidays"
    Squad ||--o{ Task : "stories"
    Squad ||--o{ Resource : "people on board"
    Squad ||--o| SquadJiraConfig : "Jira settings"
    Squad ||--o{ SprintHistory : "archives"
    Squad ||--o{ PersonHome : "home of"
    Squad ||--o{ PersonBorrow : "borrows"
    User ||--o{ Resource : "is"
    PlannerMeta ||--o{ TaskEstimatedBaseline : ""
    PlannerMeta ||--o{ TaskNeedRemark : ""
    PlannerMeta ||--o{ DashboardTaskOrder : ""
    Task ||--o{ TaskAssignee : "assigned"
    Task ||--o{ TaskTag : "tagged"
    Task ||--o| TaskJiraLink : "linked issue"
    TaskJiraLink ||--o{ TaskJiraSubtask : "sub-tasks"
    Resource ||--o{ TaskAssignee : "works on"
    Resource ||--o{ JiraAssigneeMap : "mapped"
    SquadJiraConfig ||--o{ JiraAssigneeMap : "assignee map"
    PersonHome ||--o{ PersonBorrow : "lent to"
    PersonHome ||--o{ PersonVacation : "vacations"
    Squad ||--o{ StoryUpdate : "updates log"
    Squad ||--o{ StoryBlockedAck : "blocked answers"

    Squad {
        string id PK
        string name
        string emEmail
        boolean hidden
    }
    User {
        string id PK
        string email UK
        string jiraAccountId UK
        string role
        string squadId FK
        datetime deletedAt
    }
    SprintConfig {
        string squadId PK
        string sprintStartDate
        int hoursPerDay
        datetime updatedAt
    }
    Task {
        string id PK
        string squadId FK
        string status
        float feHours
        float beHours
        int position
    }
    Resource {
        string id PK
        string squadId FK
        string name
        string type
        float capacityHours
        string jiraAccountId
        int position
    }
    TaskJiraLink {
        string taskId PK
        string parentIssueKey
        json syncedFields
    }
    PersonHome {
        string jiraAccountId PK
        string squadId FK
        int oneToOneDay
    }
    SprintHistory {
        string id PK
        string squadId FK
        datetime archivedAt
        json tasksSnapshot
    }
```

### Rules

- Never run migrations or destructive commands against the **production** branch by hand. Production migrations run only through the Vercel build (`prisma migrate deploy`).
- Migrations are written offline (`prisma migrate diff ... --script`), tested on **staging** first, and must not modify or delete existing data without approval.
- Nothing is permanently deleted from the app: history is kept forever, squads are hidden (`Squad.hidden`), people are removed softly (`User.deletedAt`) and can be restored.

---

## 5. Hosting, branches and deploys

| Piece | Where |
| --- | --- |
| App | Vercel, region `fra1`. Build: `prisma migrate deploy && prisma generate && next build --webpack` ([vercel.json](vercel.json)) |
| Database | Neon, region `aws-eu-central-1` |
| Code | GitHub |

```mermaid
flowchart LR
  dev[Local machine<br/>uses Neon staging] -->|push| staging[git: staging]
  staging -->|Vercel Preview<br/>Neon staging| preview[Preview URL]
  staging -->|merge after checks| master[git: master]
  master -->|Vercel Production<br/>Neon production| prod[Live app]
```

- **Never push straight to `master`.** Work on `staging` (or a feature branch), check it on the Preview URL, then merge to `master`.
- Every deploy runs `prisma migrate deploy` against the database of that environment. Check that Preview points at the **staging** Neon branch before pushing a migration.
- Push to Jira from staging writes **real** Jira tickets: Jira has no staging copy.

---

## 6. Features and UI map

| Page | Route | What you can do | Who |
| --- | --- | --- | --- |
| Sign in | `/sign-in` | Email + Jira API key, then pick a squad | Everyone |
| Dashboard | `/` | The story board (see below), sprint window summary, **Start New Sprint** | All view · edit: EM, editor, super admin · new sprint: EM, super admin |
| Capacity | `/capacity` | Each home person's sprint hours: reserved (shared activities by level and track), days off (dated vacations), planner estimates of stories Jira does not count yet, Jira estimates (development for the assignee, testing for the QC engineer; managers: none) here and lent to borrowing squads; remaining, over capacity, 🚩 when nothing is left; squad totals; borrowed people's hours here; **Refresh from Jira**; **Days off** opens the vacation dialog; **1-1 days** (shown when an activity falls on each person's 1-1 day): the EM picks each person's day. The planning day (one per sprint) counts as a working day, but what its meetings leave is not free for tasks (no story work on it). People without a level are listed but not counted; product managers and senior EMs are left out | All squad roles view · days off: as on My People · 1-1 days: EM, super admin |
| Timeline | `/timeline` | Gantt view of each story's phases: FE/BE/Mobile → Integration → QC → Buffer → UAT → Production | All |
| History | `/history` | Archived sprints, recalculated; **Restore** one to the live board (the live board is archived first) | All view · restore: EM, super admin |
| Delivery | `/delivery` | Jira-based delivery report for a date range: estimated and actual hours per ticket with the over/under difference, filters, **Export to Excel** | EM, super admin |
| Squad → My People | `/squad?tab=people` | People by title, each with the Capacity page's numbers (reserved, days off, Jira, hours left, 🚩) and **Refresh from Jira**; **Borrow** a person from another squad | All view · borrow: EM, super admin |
| Squad → Vacations | `/squad?tab=vacation` | Month calendar: each person has a colour and each vacation is one connected bar; the current sprint is highlighted (blue band), public holidays and weekends are shaded, and today is circled. Point at a name to see only their days off; click a bar or name to edit (`vacationCalendarLayout.ts`) | EM and super admin edit anyone; editors edit their own |
| Squad → Sprint settings | `/squad?tab=sprint` | Seven sections, each hidden until **Show** (or **Show all**): this squad's sprint (dates, hours, release ordering), who's off this sprint, working days, hours and holidays (all squads), mobile apps, story statuses, Jira hours fields, reserved activities. Each header shows a summary, **This squad** / **All squads**, and **You can edit** / **View only** (and **Unsaved** when hidden mid-edit) | Everyone sees every section · release ordering and every shared section: super admin (the API refuses an EM's release-ordering change) |
| Squad → Jira fields | `/squad?tab=jira` | Jira site, project, field ids (**Hours fields**: Estimate and Actual side by side; **Story fields**: QC engineer, product manager, branch), issue types left out of Delivery | Super admin |
| Squad → Access Control | `/squad?tab=access` | Squads (name, icon from a fixed set, unique per squad; `Squad.icon`), people, titles, roles, access on/off; capacity level per person ("Needs a level" until set; not shown for product managers) | Super admin · level: super admin, or the EM of the person's home squad |
| Help | `/docs` | In-app guide | All |

Old routes `/config`, `/resources` and `/jira-settings` redirect to the matching Squad tab. `/user-management` still opens Access Control directly.

**The story board (Dashboard)**

- Add a story, or paste many at once (bulk add).
- Hours per discipline (BE, FE, Android, iOS, Integration, QC, Buffer); assignees per discipline; hours are split between assignees.
- Mobile options: app flag (apps come from board settings; none are built in. Until a list is saved, the list is the app flags stories already use), "iOS needed", mobile start date. Integration needs: DevOps, CDC, DB sync, other squad, third party.
- Status, priority (PO order), release group, tags, to-dos, comments with @mentions (stored in Jira).
- Filters: status, issue type, kind, owner (EM / Team / PM), Jira sprint, search, **⚠ No update** (open stories with no update for 5 working days); sort (including **Last update**, oldest first).
- **Updates log** (📝 **Updates** button on each story, on its own line under the story name next to 💬 **Jira comments**; both are square buttons, unlike the round tags such as Story, EM and PM): short notes on where a story stands, kept in the app (not Jira); hover shows the latest, click shows all and adds one (280 characters). Anyone in the squad writes, reviewers included; the writer, the EM or a super admin deletes (soft delete).
- **Blocked sub-tasks**: **⛔ N sub-task(s) blocked · Review ›** under the story's status (solid red while the EM still has to answer; **Details ›** otherwise). It opens a dialog listing the blocked sub-tasks (key with a Jira link, role or summary, assignee). The EM (or a super admin) chooses **Block story** (sets Blocked; push to send it) or **Keep status** (remembered for everyone until another sub-task gets blocked); everyone else sees the list.
- **Messages and questions** open as an in-app box over the page, never a browser pop-up: `showAlert` / `showConfirm` / `showPrompt` in `src/lib/ui/appDialog.ts`, shown by `AppDialogHost` (mounted once in `AppShell`). Remove, hide and restore have a red button; Escape or a click outside cancels. ESLint `no-alert` keeps browser pop-ups out.
- Bulk actions: status, assignees, add to / remove from the Jira sprint, copy.
- **Mark Progress** (EM): freezes the "Estimated" dates and progress snapshot.
- **Push / Pull** with Jira, conflict check before push, and a "Jira has changes" banner.
- Per-story timeline, zero-hour ticket list (Tasks menu: every story of the squad in any sprint with a missing or 0 estimate, and open sub-tasks with missing or 0 hours, grouped by story; Blocked, Staging, UAT, Ready for Production and Production left out), Jira sub-task status chips.

**Scheduling rules** ([src/lib/scheduler/](src/lib/scheduler/))

- FE, BE and Mobile run in parallel, then Integration → QC → Buffer → UAT → Production.
- Working days: every day except the weekend (Friday and Saturday by default; a super admin changes it in Squad → Sprint settings → shared settings). The sprint's first working day after the weekend (Sunday by default) is its planning day (all meetings, no development); a sprint has one planning day however long it is, so in a sprint longer than two weeks the day 14 days later is a normal working day (after the sprint ends, every other such day is a planning day again). The release warning marks releases on the last working day before the weekend (Thursday by default).
- Capacity: hours per day × working days. The shared development hours per day (6 by default) count as development time; the rest is breaks and meetings.
- Production is the next business day, with a cutoff (16:00 by default) after which it moves to the following working day at the next-day release time (10:00 by default). Both are shared settings.
- Release order per squad: *earliest stories first* or *latest release only*.
- Story statuses are a shared list (Squad → Sprint settings). Names must match the Jira workflow; each status behaves like one of the planner's built-in statuses (`src/lib/scheduler/taskStatus.ts`), which decides its phase, release dates and Jira steps. The Delivery report groups it the same way. To Do and Discoped keep their names.

---

## 7. Authentication and authorization

### Sign in

1. The person enters a company email and their **Jira API key**.
2. `POST /api/auth/pre-sign-in` (rate-limited) checks the email domain, checks the key against Jira (`/myself`; the email Jira returns must match), and returns the squads this person may open.
3. The person picks a squad, and NextAuth creates a **JWT session** (7-day sliding, httpOnly secure cookie).
4. The Jira token is stored **encrypted** (AES-256-GCM) in `JiraAccount`, never in the JWT or the browser. Sign-out deletes it.

### Roles

| Role | Scope | Can |
| --- | --- | --- |
| `super_admin` | All squads (has a squad switcher) | Everything: access control, shared settings, Jira fields, any squad's board and sprint |
| `em` | The squad picked at sign-in | Edit the board, run the sprint (dates, new sprint, restore, Mark Progress, buffer), borrow people, edit vacations, Delivery report |
| `editor` | Their squad | Edit the board (not sprint dates, Mark Progress or buffer); edit their own vacation |
| `reviewer` | Their squad | Read only |

- A session is locked to **one squad and one role**. Requests for another squad are refused unless you are a super admin.
- The server checks every request again. Hidden buttons are only a convenience.
- Saving the board runs a **sprint guard** on the server: an editor cannot change sprint dates, Mark Progress or buffer hours, and an EM cannot change shared settings.
- Access changes bump `SessionVersion`, which signs the person out. Roles are also re-read every 5 minutes.

Code: [src/auth.ts](src/auth.ts), [src/proxy.ts](src/proxy.ts), [src/lib/access/](src/lib/access/), [src/lib/authz/](src/lib/authz/).

---

## 8. Architecture

```mermaid
flowchart TB
  subgraph Browser
    pages[Pages and components]
    store[Zustand store<br/>schedule engine runs here]
    sync[PlannerServerSync<br/>autosave and load]
  end
  subgraph Vercel
    proxy[proxy.ts<br/>session gate and rate limit]
    routes[Route handlers<br/>src/app/api]
    lib[Domain modules<br/>src/lib]
  end
  db[(Neon Postgres)]
  jira[Jira Cloud REST API]

  pages <--> store
  store <--> sync
  sync -->|fetch JSON| proxy --> routes --> lib
  lib --> db
  lib --> jira
```

- The **schedule is calculated in the browser** ([src/lib/scheduler/engine.ts](src/lib/scheduler/engine.ts)) from tasks, people and sprint settings. The server stores the inputs.
- The board **autosaves** about 1 second after an edit (`POST /api/board`). Read-only users reload every 30 seconds.
- Conflicts: every save sends the board version it started from. If someone else saved first, the server answers **409** and the app reloads.
- Jira is only called from the server, with the signed-in person's own token.

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## 9. Code structure

```text
prisma/
  schema.prisma            Database schema
  migrations/              SQL migrations (applied in order)
  seed.ts                  One-time import from data/*.json
scripts/                   One-off data repair scripts
docs/                      ARCHITECTURE.md, USER_GUIDE.md
src/
  auth.ts                  NextAuth setup: sign-in, JWT, session refresh, sign-out
  proxy.ts                 Runs before every request: CSRF check, auth rate limit, session gate, CSP nonce, redirects
  app/                     Pages (App Router) and API routes
    page.tsx               Dashboard
    timeline/ history/ delivery/ squad/ docs/ sign-in/ user-management/
    config/ resources/ jira-settings/     Redirects to /squad tabs
    api/                   Route handlers (section 11)
  components/
    tasks/                 Story board (TaskTable) and its dialogs
    resources/             My People, borrow, vacations, Jira fields, person details
    config/                Sprint settings form, holidays, calendar, appearance
    access/                Access Control: people, squads
    delivery/              Delivery report view
    sync/                  Autosave/load, Jira push/pull banners and dialogs
    timeline/              Gantt timeline
    layout/                App shell, navigation, squad switch
    common/ docs/ providers/
  store/                   Zustand stores: planner board, Jira sync, save status
  lib/
    scheduler/             Schedule engine, calendar, capacity, utilization, shared settings
    planner/               Board helpers: bulk paste, carry-over, people and homes, vacations, sprint guard, settings store
    integrations/jira/     Everything that talks to Jira: push, pull, search, comments, sprints, delivery report
    tracker/               The `Tracker` interface API routes use, and its Jira implementation
    people/                The person service (`@/lib/people`) and the only PersonHome writer
    access/                Roles, capabilities, access registry, person profiles
    authz/                 Session scope, entitlements, board storage (DB <-> board), Jira credentials
    http/                  PublicError, error responses, JSON body reader with size limits
    validation/            Zod schemas for request bodies
    history/ config/ db/ crypto/ logging/ security/ ui/ async/
  constants/ types/ test/
```

---

## 10. Main flows

### Sign in

```mermaid
sequenceDiagram
  actor U as User
  participant S as Sign-in page
  participant P as /api/auth/pre-sign-in
  participant J as Jira
  participant A as NextAuth
  U->>S: email + Jira API key
  S->>P: POST
  P->>J: GET /myself (Basic auth)
  J-->>P: account id, email
  P-->>S: squads this person can open
  U->>S: pick squad
  S->>A: signIn(credentials, squad)
  A->>J: check key again
  A-->>U: JWT cookie (role, squad)
```

The picked squad is handed to the app once (`src/lib/authz/signInSquad.ts`), so a super admin opens it instead of the squad remembered from their last visit.

### Edit and save the board

```mermaid
sequenceDiagram
  participant UI as Board
  participant St as Store
  participant API as /api/board
  participant DB as Postgres
  UI->>St: edit (hours, status, ...)
  St->>St: recalculate schedule
  St->>API: POST board + base version (after ~1 s)
  API->>DB: lock SprintConfig row, compare version
  alt someone saved first
    API-->>St: 409 STALE_WRITE
    St->>API: GET latest board
  else
    API->>DB: sprint guard, replace board rows
    API-->>St: new version
  end
```

### Push a story to Jira

1. The board checks Jira for changes first (`tasks/check-remote-changes`). If Jira changed, the person can pull first, push anyway or cancel.
2. `POST /api/tracker/stories/{taskId}/push` creates or updates one Jira sub-task per person and role, with the estimate hours, and moves its status.
3. The story's synced values are saved, so the board knows when it needs another push.

### Start a new sprint (EM)

1. Pick the start date and, if needed, a custom end date. Set the remaining hours for unfinished stories.
2. The app saves pending edits, then sends one request (`POST /api/board/sprints`) that archives the current board to History and saves the new board in one transaction. If either fails, nothing changes.
3. The new sprint takes the **shared** settings (hours per day, start time, length, public holidays inside the sprint).
4. Unfinished stories carry over, and **everyone** gets the sprint's full capacity.

### Change shared sprint settings (super admin)

On Save the app asks: **Now** (update every squad's current sprint) or **From each squad's next sprint**.

---

## 11. API reference

All routes are under `src/app/api/`. All except `/api/auth/*` need a session. The squad comes from the `x-squad-id` header (or `?squadId`) and must be allowed for the session. A request for a squad outside the session is refused with 403 (no silent fallback); with no squad given, the session's own squad is used. A request without a session answers 401 `UNAUTHENTICATED`. Bodies over the size limit answer 413.

| Route | Methods | Access | Purpose |
| --- | --- | --- | --- |
| `/api/auth/[...nextauth]` | GET, POST | Public | NextAuth |
| `/api/auth/pre-sign-in` | POST | Public, rate-limited | Check the tracker API key, list squads |
| `/api/auth/clear-jira-token` | POST | Session | Delete the stored tracker token |
| `/api/board` | GET · PUT | Read · write (+ sprint guard) | Load / save the board (POST also saves) |
| `/api/board/sprints` | POST | EM, super admin | Start a new sprint: archive + new board in one transaction |
| `/api/board/story-updates` | GET · POST | Read · read (reviewers too) | The squad's Updates log (newest first, plus the EM's blocked answers) · add an update (`{ taskId, text }`, up to 280 characters) |
| `/api/board/story-updates/{id}` | DELETE | Read: the writer, EM, super admin | Hide an update (soft delete) |
| `/api/board/blocked-ack` | PUT | EM, super admin | The EM's **Keep status** to "Make the story Blocked too?" (`{ taskId, subtaskKeys }`) |
| `/api/history` | GET · POST | Read · EM, super admin | List or read archives · archive a sprint (used by Restore) |
| `/api/squads` | GET | Session | Squads you can see |
| `/api/squads/pms` | GET | Read | Product manager names |
| `/api/squads/pms/story-flags` | POST | Read | PM flags for issue keys (POST because the keys are in the body) |
| `/api/people` | GET · PUT | Read · super admin | Roster · pick the home of a duplicate account |
| `/api/people/vacations` | POST, PATCH, DELETE | Write (editors: own days off) | Add, move, remove days off |
| `/api/people/one-to-one-day` | PUT | The squad's EM · super admin | Set or clear a home person's 1-1 day (`{ accountId, day: 1–60 \| null }`; null = the last working day of the sprint's first week) |
| `/api/people/borrows` | GET, POST | EM, super admin | People you can borrow · borrow one |
| `/api/access` | GET · PATCH, PUT | All roles · super admin | Access registry; PATCH turns sign-in on/off (squads are hidden, never deleted) |
| `/api/access/people` | POST, DELETE | Super admin | Create/update a person · remove (soft delete) |
| `/api/access/level` | PUT | Super admin · EM of the person's home squad | Set or clear one person's capacity level (changes nothing else on the person) |
| `/api/settings/app` | GET · PUT | Public · super admin | Allowed email domain (GET is public for the sign-in page) |
| `/api/settings/board` | GET · PUT | Session · super admin | Shared board settings: mobile apps (ids never change; hide, never remove) and story statuses (a rename also renames stories and their stored Jira copy; a used status cannot be removed) |
| `/api/settings/jira-hours` | GET · PUT | Session · super admin | Shared Jira hours rules (J-1): for each of the five hours fields the statuses Jira needs it for, and the expected review share the Delivery report uses (J-2, default 10%). The field ids are per squad (`/api/tracker/config`); the shared `fieldIds` it still accepts are only a fallback for a squad that has none |
| `/api/settings/capacity` | GET · PUT | Session · super admin | Shared reserved activities for the Capacity page (names unique; hours per level per sprint, per working day or per team member; which days) |
| `/api/capacity/jira-hours` | GET · POST | Squad member (read access) | GET: the saved open-sprint Jira hours of the squad, plus its home people's hours on squads that borrow them. POST: read Jira again for the squad and those borrowing squads with the caller's own Jira key and save (each squad's current sprint: the active sprint most of its board's stories are in; a squad read in the last minute is reused) |
| `/api/settings/sprint` | GET · PUT | Session · super admin | Shared sprint settings (`apply: now / next_sprint`) |
| `/api/tracker/config` | GET, PUT | Super admin | Squad tracker settings |
| `/api/tracker/status` | GET | Session | Is the tracker connected |
| `/api/tracker/delivery` | GET, POST | EM, super admin | Delivery report · Excel export |
| `/api/tracker/issues/preview` | GET | Read | Issue hover preview |
| `/api/tracker/issues/{key}/comments` | GET · POST | Read · write | Comments |
| `/api/tracker/issues/{key}/comments/{id}` | PUT, DELETE | Write | Edit/delete a comment |
| `/api/tracker/users/mentions` | GET | Write | @mention suggestions |
| `/api/tracker/sprint/stories` | POST | Write | Move issues into the open sprint |
| `/api/tracker/backlog/stories` | POST | Write | Move issues to the backlog |
| `/api/tracker/stories/changes` | POST | Write | Which stories changed in the tracker (POST because the baselines are in the body) |
| `/api/tracker/stories/discovery` | POST | Write | Find EM/PM stories in the tracker |
| `/api/tracker/stories/hours-check` | POST | Write | Before a Push: what stops it (`problems`: a status Jira offers no way to, for the story or a sub-task, with the statuses Jira does offer; or a story that could not be checked) and the empty hours fields the status changes need (`stories`, J-1), per story and sub-task (read only; up to 100 stories; `stories: []` when no rules are set) |
| `/api/tracker/stories/squads` | POST | Write | Which of the given stories the tracker's Squad field gives to another squad (read only; up to 500 keys) |
| `/api/tracker/stories/{taskId}/pull` | POST | Write | Pull one story |
| `/api/tracker/stories/{taskId}/push` | POST | Write | Push one story |

Pull and push keep their names because the app uses them as terms ("Push to Jira"). The old paths (`/api/planner-state`, `/api/integrations/jira/*`, `/api/user-management`, …) were removed in Dec 2026; nothing outside the app called them.

Request bodies are validated with Zod ([src/lib/validation/apiBodies.ts](src/lib/validation/apiBodies.ts)) and size-limited: 256 KB by default, 4 MB for board, history and delivery.

---

## 12. Errors

Every API error has the same JSON shape ([src/lib/http/apiError.ts](src/lib/http/apiError.ts)):

```json
{ "error": "Message safe to show the user", "code": "FORBIDDEN" }
```

`error` is always a readable string; `code` is a fixed value the client can check. Some errors add fields (listed below).

| Status | `code` | When | Extra fields |
| --- | --- | --- | --- |
| 400 | `BAD_REQUEST` | Invalid request or invalid JSON | |
| 400 | `VALIDATION` | Body failed its schema | `fields`: names of the fields that failed (never the schema or the values) |
| 401 | `UNAUTHENTICATED` | No session, or session revoked | |
| 403 | `FORBIDDEN` | Signed in but not allowed (role, squad, sprint guard) | |
| 404 | `NOT_FOUND` | Not found | |
| 409 | `STALE_WRITE` | Board changed since you loaded it | `serverUpdatedAt` |
| 409 | `CONFLICT` | Other conflicts (for example a duplicate name) | |
| 413 | `PAYLOAD_TOO_LARGE` | Request body too large | |
| 429 | `RATE_LIMITED` | Too many sign-in attempts | `Retry-After` header |
| 502 | `UPSTREAM` | Jira failed | |
| 503 | `UNAVAILABLE` | Database busy or unreachable | |
| 500 | `INTERNAL` | Anything unexpected (details are logged, never returned) | |

How it works:

- Every route handler is wrapped in `withRoute(event, fallback, handler)`. A thrown error never reaches the browser as a crash page: it becomes a JSON error. Error responses a handler builds by hand get their `code` added.
- `toErrorResponse(error, fallback, event, context?)` is the one error map. Route catch blocks only handle their own special cases (for example 409 `STALE_WRITE`) and pass everything else to it:
  - `PublicError` → its own message and status;
  - `ZodError` → 400 `VALIDATION`;
  - `SyntaxError` → 400;
  - Prisma "not found" → 404, database busy → 503;
  - anything else → logged (with `context`) and answered with the fallback and 500. Only a database that is unreachable or busy gives 503.
- `PublicError(message, status)` is for messages safe to show. Domain errors (`AccessPersonError`, `JiraApiError`, `SetPersonHomeError`, ...) extend it.
- Helpers built on the same map: `apiError(status, message, extra)`, `validationError(zodError, message)`, `forbidden()`, `unreadableBodyResponse()`.

---

## 13. Security

### In place

| Area | What is done | Where |
| --- | --- | --- |
| Sign-in | Email domain gate, Jira key checked against Jira, Jira email must match | `src/auth.ts`, `src/lib/integrations/jira/signIn.ts` (via `Tracker.verifySignIn`) |
| Sessions | JWT, httpOnly, Secure, SameSite=lax, `__Secure-`/`__Host-` cookies, 7-day sliding; required `AUTH_SECRET` in production | `src/auth.ts` |
| Revocation | `SessionVersion` bump signs a person out; roles re-read every 5 minutes; sign-out clears the Jira token. If the database is down, a known revocation still applies and a session unchecked for 15 minutes is treated as revoked (fail closed) | `src/auth.ts`, `src/lib/authz/sessionRevocation.ts` |
| Access control | Session locked to one squad and role; every route re-checks; squad id from the request must be in the allowed list (no IDOR) | `src/lib/access/server.ts`, `src/lib/integrations/jira/apiAuth.ts` |
| Sprint guard | Server refuses sprint changes an editor or EM is not allowed to make | `src/lib/planner/sprintLifecycleGuard.ts` |
| Input | Zod schemas, body size limits, squad id pattern, Jira issue key pattern, JQL escaping | `src/lib/validation/`, `src/lib/http/readJsonBody.ts`, `src/lib/integrations/jira/jql.ts` |
| SQL | Prisma; the few raw queries (row lock, relinks, rate limit) use tagged templates, so every value is a bound parameter | `src/lib/authz/squadStorage.ts`, `src/lib/security/rateLimit.ts` |
| SSRF | Jira URL must be `https://<name>.atlassian.net` | `src/lib/integrations/jira/credentials.ts` |
| Secrets | Jira tokens encrypted with AES-256-GCM; `.env*` git-ignored; no secrets in code | `src/lib/crypto/secretBox.ts` |
| Errors | Safe messages only; internal errors logged on the server | `src/lib/http/` |
| CSRF | SameSite cookies, plus API writes from a browser must come from this site (`Origin` / `Sec-Fetch-Site`) | `src/proxy.ts`, `src/lib/security/sameOrigin.ts` |
| Logs | Every log field is redacted: emails masked, secrets and tokens removed, long text cut | `src/lib/logging/redact.ts` |
| Dependencies | Dependabot weekly updates to `staging`; `npm audit` fixes applied within the current major versions; scoped `overrides` in `package.json` for fixes a parent package has not shipped yet | `.github/dependabot.yml` |
| Headers | HSTS, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy, no `X-Powered-By` | `next.config.ts` |
| CSP | Per-request nonce: only scripts the app rendered can run (`strict-dynamic`, no `unsafe-inline`/`unsafe-eval` in production); `connect-src` and `img-src` are `self`. Styles keep `unsafe-inline` for React style attributes | `src/proxy.ts`, `src/lib/security/csp.ts` |
| Redirects | `callbackUrl` checked (no open redirect) | `src/lib/ui/safeCallbackUrl.ts` |
| Rate limit | Sign-in endpoints, counted in Postgres and shared by every instance (hashed keys; per-instance fallback if the database is down) | `src/proxy.ts`, `src/lib/security/rateLimit.ts` |
| XSS | No `dangerouslySetInnerHTML`, `eval` or `innerHTML` | |

### Not handled yet

Listed with priorities in the [improvement plan](#17-improvement-plan) (S-1 to S-14).

---

## 14. Jira integration

All Jira calls live in [src/lib/integrations/jira/](src/lib/integrations/jira/) and use the signed-in person's own token. The Jira site and fields are set per squad in the database.

| Feature | Jira API used |
| --- | --- |
| Sign-in check | `/rest/api/3/myself` |
| Pull stories, discover EM/PM stories, Delivery report | Search (JQL), issue, changelog |
| Push | Create/update sub-tasks, estimates, transitions |
| Sub-tasks | Pull and Push read every sub-task under the story (`parent = KEY`, all pages). Those whose summary starts with [FE], [BE], [Android]/[MO] or [IOS] carry hours and people; every other one is kept in `TaskJiraLink.otherSubtasks` (key, summary, status) and shown in the row's sub-task list with a dashed border. They are never counted in hours or pushed. When a story goes to Production or Done, every open sub-task (role or other) goes to Done, or to Production when its workflow has no Done (the project's statuses per issue type, `GET /project/{key}/statuses`, cached 10 minutes); a Closed story closes them (`moveSubtasksToFinal`, `subtaskFinalCandidates`) |
| Find EM/PM stories | Reads every page Jira returns (100 issues a page, no cap); the board may send up to 10,000 story keys it already has (1 MB body, 60 s route limit) |
| Sprints | Jira Agile: open sprint, move issues |
| Comments, @mentions | Issue comments, user search |
| Squad check | `key in (…)` searches (100 keys each) reading only the Squad field: on Dashboard open, every 3 hours, for new links, on Pull and before Push. A story whose field does not include this squad's option is removed from the board (Push refuses it with 409). Empty field = kept |
| Hours on status changes (J-1) | Before a Push, stories whose status changes (or that go to Production/Done) are checked: the story and its sub-tasks are read (`parent = KEY`) for the hours fields (ids from the squad's Jira settings) the shared rules need on the statuses the move enters (the target and those passed on the way). The empty ones are asked for in a dialog. Push writes the typed values, then sets the story's Development Actual, Testing Actual and Review Time to the sum of its sub-tasks (only when it differs), then changes the status; a value Jira won't take as an edit is sent with the status change instead. Estimates Push already writes are never asked; every box must be filled (`transitionHours.ts`) |
| Check before Push | Before anything is sent, each story's first status step and each sub-task's first step to its goal (above) are checked against the transitions Jira offers (`pushCheck.ts`, `firstStatusStep`). A step Jira does not offer (for example a Blocked sub-task), or a story that could not be read, stops the whole Push: nothing is sent and the dialog lists each problem with the statuses Jira does offer. Status walks go step by step and never step into Pending Bug Fixes (a dead end that only leads back to Ready for Testing; `isLoopBackJiraStatus`) |
| Write errors | A refused create, update or status change (400, 409, 422) shows Jira's own reasons (`errorMessages` and per-field `errors`, at most 4, 200 characters each; never the raw body); other failures keep the safe message (`jiraWriteErrorMessage` in `jiraErrors.ts`) |
| Capacity page hours | One search per squad (`Tracker.capacity.openSprintHours` → `loadOpenSprintHours`, read only): every issue in the open sprint with the squad's Squad field, epics left out; statuses filtered after the search (`CAPACITY_COUNTED_STATUSES`: Ready for Development, To Do, In Progress, Ready for Review, In/Initial/Final Review, Staging, Ready for Testing, Testing, UAT, Ready for Production, Production). Development hours (Development Estimate, else Original Estimate) → assignee; testing hours (Testing Estimate) → QC Engineer (user field). A parent is counted through its sub-tasks when they carry that kind of hours. Engineering managers and senior EMs: Jira ignored. Saved in `CapacityJiraHours` (`subtaskCount` = issues counted); a refresh within a minute reuses the last read |

**The Tracker seam.** Jira is wrapped so it can be replaced:

| Where | What |
| --- | --- |
| [src/lib/tracker/tracker.ts](src/lib/tracker/tracker.ts) | The `Tracker` interface: sign-in check, stories (pull, push, remote changes, discovery, preview), comments, sprints, users, delivery report |
| [src/lib/tracker/jiraTracker.ts](src/lib/tracker/jiraTracker.ts) | The Jira implementation; `getTracker()` in [index.ts](src/lib/tracker/index.ts) returns it |
| `@/lib/tracker` | Server helpers next to `getTracker()`: access checks that load the caller's tracker key, the squad's tracker settings, tracker people lookups |
| `@/lib/tracker/shared` | Browser-safe helpers: story links, sync tags, sprint filters, comment text, bulk messages, delivery rules |
| [src/lib/integrations/jira/](src/lib/integrations/jira/) | The Jira code itself. All requests go through one client (`jiraFetch` / `jiraAgileFetch`) |

An ESLint rule (`no-restricted-imports` in `eslint.config.mjs`) stops any code outside `src/lib/tracker` and the Jira folder from importing Jira modules directly.

**Sign-in.** While Jira is the tracker, people sign in with their email and their own **Jira API key**, as today (`Tracker.verifySignIn`).

**TODO when switching to another tool:**

1. Write `src/lib/tracker/<tool>Tracker.ts` implementing `Tracker`, and return it from `getTracker()`.
2. Sign-in: use the same method with the new tool's **API key or personal access token**, checked against its "current user" endpoint in `verifySignIn`. If the tool has no such key, choose another sign-in method then.
3. Re-point `@/lib/tracker` and `@/lib/tracker/shared` to the new tool's helpers (story-link format, sync tags, delivery rules).
4. Data still uses Jira names: `JiraAccount`, `SquadJiraConfig` and the `jira*` columns. Rename them with Prisma `@map` (code names change, database columns stay) or a migration.
5. API paths are neutral (`/api/tracker/...`); some UI text and the `clear-jira-token` path still say "Jira". Reword them for the new tool.

---

## 15. Testing and quality checks

| Check | Command | Status |
| --- | --- | --- |
| Unit and route tests | `npm test` | 200 files, 1,593 tests passing (30 Dec) |
| End-to-end (API + browser) | `npm run e2e` | 54 tests passing (22 Dec) |
| Load and stress | `npm run e2e:load` | No failures at 50 readers + 2 writers; a burst of 10 saves from one version gives 1 save and 9 conflicts (409) |
| Types | `npm run typecheck` | Clean |
| Build | `npm run build` (also run by the pre-commit hook) | Passing |
| Lint | `npm run lint` | Clean |

Unit and route tests sit next to the code (`*.test.ts`, route tests in `src/app/api/**/route.test.ts`).

**End-to-end tests** (`e2e/`, Playwright) run the production build against a real database:

- **Database:** the test (staging) database. `e2e/run.ts` refuses to start unless both `DATABASE_URL` and `DIRECT_URL` point at the host named in `E2E_ALLOWED_DB_HOST` (set it in `.env.e2e`, which is not committed; the URLs come from `.env.local`). Never point it at production.
- **Jira is never called:** the test server is started with `e2e/support/blockNetwork.cjs`, which refuses every outgoing HTTP(S) request; the browser aborts every request that leaves the machine. The run ends with the list of refused hosts (so far: none).
- **Fake Jira (T-8):** the runner starts an in-memory Jira (`e2e/support/fakeJira.ts`) on localhost (`E2E_FAKE_JIRA_PORT`, default the server port + 1). The north test squad's Jira settings point at the made-up site `e2e-fake-jira.atlassian.net` (project ABC, made-up estimate and actual hours field ids, Dev A and Dev B mapped to fake accounts), and the EM has a made-up encrypted token. The network guard sends only that host's `fetch` calls to the fake, so the app's real Push, Pull and sub-task code runs end to end. Tests seed issues, sub-tasks and required transition fields with `resetFakeJira` and read the issues and request log with `readFakeJira` (`e2e/api/jira.spec.ts`). The test squad's settings row is dated 2000-01-01, and the "any squad" site fallback and the new-squad template skip `e2e-` squads (`notTestSquadJiraConfig`), so the fake site is never used for a real squad or sign-in.
- **Data:** each run creates two `e2e-<run>-…` squads and `e2e-<run>-…@example.com` users (super admin, EM, editor, reviewer, an EM of the other squad, and one whose access is turned off), saves the shared settings first, and always writes the settings back and deletes its own rows at the end, also after a failure. A run removes leftovers of an earlier stopped run.
- **Sign-in:** the runner signs each test user in with a session cookie made with a one-run secret (no Jira sign-in), shaped like the one Auth.js issues.
- **What is covered:** 401 when signed out, roles and squad scope (403), cross-site writes, Access scope, turning access off signs the person out, board save round trip, 409 on stale saves, 304 polling, 413 and 400 limits, shared status list (add, rename on stories and their stored Jira copy, blocked removal), starting a sprint (EM only, archived to History, stale start refused), tracker routes failing cleanly without Jira, Delivery role check, Pull (story, role sub-tasks and other sub-tasks), Push (sub-tasks per person with hours and assignees, parent estimates, status), Push to Production closing every open sub-task, a refused status change with Jira's reason, and in the browser: sign-in redirect, dashboard, editing a story name saved to the database, reviewer read-only, another squad's stories hidden, the shared settings page, and every page opening without a page error.
- Add `--build` to build first (the runner also builds when there is no build). Other arguments go to Playwright, e.g. `npm run e2e -- --project=api`.

**Load test** (`e2e/load/loadTest.ts`, same runner and safeguards): rising readers (`E2E_LOAD_STAGES`, default 5, 10, 25, 50; `E2E_LOAD_SECONDS` per stage, default 20) on the test squad plus read-only loads of one real squad, two writers saving a 60-story board throughout, then a burst of 10 saves from one version. It reports requests, p50/p95/p99/max and failures per endpoint. Run from a PC, every database query crosses the internet (about 90 ms to the Frankfurt database), so the times are far above production, where Vercel (`fra1`) and Neon (eu-central-1) are in the same region; what it shows is stability, conflict handling and where requests queue (5 database connections per server instance).

--- | --- | --- |
| Unit tests | `npm test` | 200 files, 1,593 tests passing (30 Dec) |
| Types | `npm run typecheck` | Clean |
| Build | `npm run build` (also run by the pre-commit hook) | Passing |
| Lint | `npm run lint` | Clean: no errors or warnings |

Tests sit next to the code (`*.test.ts`). There are no route, proxy or end-to-end tests yet.

---

## 16. Source map: where to find things

AI assistants (and new developers) start from [CLAUDE.md](CLAUDE.md): the owner's working rules, a code map, the
commands and which checks to run for each size of change.

| I want to change... | Look in |
| --- | --- |
| How dates are calculated | `src/lib/scheduler/engine.ts`, `calendar.ts`, `statusReplan.ts` |
| Capacity and utilization | `src/lib/capacity/` (numbers, Jira hours, settings), `src/components/capacity/` (page, shared box, `useSquadCapacity`), `src/lib/scheduler/utilization.ts`, `src/lib/planner/sprintCapacity.ts` |
| Shared sprint settings (hours, holidays, weekend, release times) | `src/lib/scheduler/sharedSprintSettings.ts`, `src/lib/planner/sprintSettingsStore.ts`, `src/app/api/settings/sprint/` |
| Shared board settings (mobile apps, story statuses) | `src/lib/settings/boardSettings.ts`, `src/lib/settings/boardSettingsStore.ts`, `src/app/api/settings/board/` |
| Updates log, blocked sub-tasks | `src/lib/storyUpdates/` (`shared.ts` rules, `store.ts`), `src/app/api/board/story-updates/`, `src/app/api/board/blocked-ack/`, `src/components/tasks/taskTable/useStoryUpdates.ts`, `src/components/tasks/StoryUpdatesDialog.tsx`, the chips in `TaskRow.tsx` |
| Check before Push, sub-tasks' final status | `src/lib/integrations/jira/pushCheck.ts`, `projectStatuses.ts`, `subtaskDone.ts`, `syncIssueStatus.ts` (`firstStatusStep`), `statusWalk.ts` |
| Jira hours fields (J-1; review share for J-2) | `src/lib/settings/jiraHoursRules.ts` (+ `Store`), `src/app/api/settings/jira-hours/`, `src/lib/integrations/jira/transitionHours.ts`, `src/app/api/tracker/stories/hours-check/`, `src/components/config/JiraHoursRulesForm.tsx`, `src/components/sync/JiraTransitionHoursDialog.tsx` |
| What gets saved and how | `src/lib/authz/squadStorage.ts`, `src/components/sync/PlannerServerSync.tsx`, `src/store/usePlannerStore.ts` |
| Who can do what | `src/lib/access/control.ts`, `src/lib/access/server.ts`, `src/lib/planner/sprintLifecycleGuard.ts` |
| Sign-in and sessions | `src/auth.ts`, `src/proxy.ts`, `src/lib/authz/` |
| Push / Pull | `src/lib/integrations/jira/pushSubtasks.ts`, `pullFromJira.ts`, `src/components/sync/` |
| Delivery report | `src/lib/integrations/jira/deliveryReport*.ts`, `src/components/delivery/` |
| People, homes, borrowing | `src/lib/planner/personRoster.ts`, `setPersonHomeSquad.ts`, `src/lib/access/createAccessPerson.ts` |
| Start New Sprint, carry-over | `src/store/usePlannerStore.ts` (`startNewSprint`), `src/lib/planner/` |
| Request validation | `src/lib/validation/apiBodies.ts` |
| Errors | `src/lib/http/` |

---

## 17. Improvement plan

Priorities: **Critical** (security, data integrity, things that break), **High** (real bugs, performance, architecture), **Medium** (maintainability), **Low** (cleanup).
Status: ✅ done · 🔜 next · ⏳ later. Nothing below changes behaviour without approval.

### Status at a glance (30 Dec 2026)

Done:

- [x] Security: S-1 to S-14 (sessions, rate limits, CSP, token keys, cross-site writes, logging)
- [x] Data integrity: D-1 to D-11 (soft delete only, one-transaction sprint start, locks, version checks, squad ids from names)
- [x] Performance: P-1 to P-8 (write only what changed, indexes, 304 polling, lazy dialogs, throttled local save)
- [x] Endpoints and errors: E-1 to E-8 (one error map, clean 401/403/400/413, no leaked internals)
- [x] Architecture: A-1 to A-8, A-10 and A-11 (Jira behind one tracker layer, shared settings, one person service, large files split, the dashboard table's state in hooks, a status rename no longer shows "needs push")
- [x] Docs and tests: T-1 to T-9 (route tests, end-to-end API + browser tests, load test, neutral test data, Help in step, no company data in code or migrations)
- [x] Every change goes to `staging` first; `master` moves only with the owner's OK

Still open (final list after the whole-project check, 24 Dec):

- [ ] P-9 Each server instance has 5 database connections; requests queue under heavy load on one instance. Since 21 Dec a `db_pool_wait` warning (numbers only, at most once a minute per instance) is logged when a request waited 0.5 s or more for a busy pool (`src/lib/db/poolWaitLog.ts`): raise `connection_limit` if production's logs show it often. Needs a look at production's Vercel logs (Hobby keeps runtime logs only for a short time, so check right after a busy period); close it if `db_pool_wait` never shows
- [ ] A-9 `pg` warns that one connection runs two queries at once (inside Prisma's driver adapter); matters when moving to `pg` 9. Waits on a Prisma or `pg` release (rechecked 22 Dec: none yet)
- [ ] S-9 (rest) `next-auth` 5 is still a beta, and `exceljs` has had no release since 4.4.0 (its fixes come from `package.json` `overrides`): move to `next-auth` stable when it ships; replace `exceljs` if it stays unmaintained
- [ ] A-13 Delivery rows carry a `children` list that is always empty (each ticket became its own row; rows are built with no children): remove `DeliveryChildRecord` and the code that merges child rows (`applyDeliveryDetails`, `clearPeriodFlags`, the detail keys in `DeliveryReportView`). Cleanup, no behaviour change
- [ ] A-14 `vitest.config.ts` is ES module syntax loaded as CommonJS; Vite warns its coming native config loader will refuse it: rename it to `vitest.config.mts` (or set `"type": "module"`). Cleanup
- [ ] T-10 Delivery end to end: the fake Jira answers only `parent =` and `key in (…)` searches, so the Delivery report (project search, changelogs, sprint lists) is not covered by `npm run e2e`. Its rules are unit tested and the page was checked with a sample report (22 Dec). Teach the fake those calls and add a Delivery spec

Settings to fill in the app (owner, no code):

- [ ] Super admin, for each squad: **Squad → Jira fields → Hours fields → Actual**: type the Jira field ids of Development Actual, Testing Actual and Review Time in Hours (next to the estimate fields). Then once for all squads, **Squad → Sprint settings → Jira hours fields**: tick the statuses that need each field. Until then Delivery's **Actual hours** show - and Push asks for nothing (staging had none saved on 24 Dec). Change **Expected review time** if 10% of the development estimate is not right
- [ ] Optional: to put 1-1s on each person's own day, set the 1-1 reserved activities' When to **Each person's 1-1 day** (on staging they were **Spread** on 22 Dec); each EM then picks the days on Capacity

Closed recently:

- [x] P-10 Load test from the production region: closed by the owner (22 Dec); the load test from a PC is enough for now
- [x] A-12 "To Do" and "Discoped" keep their names: owner decision (21 Dec), the app relies on them
- [x] T-8 Push, Pull and sub-tasks end to end against a fake Jira inside the tests (21 Dec; the live Jira is never used)
- [x] J-1 Jira hours on status changes (21 Dec): Push asks for the empty hours Jira needs and sends them; a story's actual and review hours are the sum of its sub-tasks
- [x] J-2 Delivery report: actual hours beside the estimated hours on each row, in the totals and in the Excel, with the over/under difference (22 Dec)
- [x] Neutral test data (24 Dec): Jira keys and names in tests and comments that may be company data replaced with placeholders
- [x] Actual hours field ids per squad (24 Dec): set under Squad → Jira fields next to the estimate fields; both tabs redesigned
- [x] One planning day per sprint (24 Dec): the mid-sprint 14-day cycle day of a long sprint is a normal working day
- [x] Push with no issues (29 Dec): a check before Push stops it with nothing sent when Jira offers no way to a status; sub-tasks follow the story to Done/Production/Closed; walks skip Pending Bug Fixes
- [x] Updates log and blocked sub-tasks on the Dashboard (29 Dec); Zero-hour list leaves out Staging, UAT and Ready for Production
- [x] In-app message boxes instead of browser pop-ups, a dialog for blocked sub-tasks, and clearer **Jira comments** / **Updates** buttons (30 Dec)

Done: **Capacity page** (replaces the reserved-hours sheet).

- [x] 1. Database: level per person, shared reserved activities with the default list; calculation module `src/lib/capacity/` (reserved hours per level and track, per-day placement, remaining and over capacity, red flag) tested against the sheet numbers. Owner choices in the defaults: every 1-1 is 45 min, Refinement is Backend only, Sprint grooming (Demo), Sprint retrospective and the squad retrospective are on the last working day
- [x] 2. Shared activities editor (super admin): Squad → Sprint settings → Reserved activities (all squads); `GET/PUT /api/settings/capacity`
- [x] 3. Level in Access (super admin; EM for their own squad): picker on each person card in Access Control, `PUT /api/access/level`
- [x] 4. Jira open-sprint sub-task hours per squad (one search, saved per squad, `POST` to refresh; the button comes with the page in step 5)
- [x] 5. Capacity page next to Dashboard (flag, vacation button, lent hours): `src/components/capacity/CapacityView.tsx`, numbers in `src/lib/capacity/squadCapacity.ts`; a refresh also reads the squads that borrow this squad's people
- [x] 6. Utilization boxes everywhere on the new numbers (My People cards, EM card, person dialog: `PersonCapacityBox` in `src/components/capacity/capacityParts.tsx`, data from `useSquadCapacity`); development hours per day setting removed (column kept, unused)
- [x] 7. Scheduler plans story work on what each day has left after reserved activities: `storyHoursByPerson` (`src/lib/capacity/squadCapacity.ts`) → `Config.personStoryHours` → `configForPerson` → shorter work window per day (`workHoursOnDay` in `calendar.ts`; a full day is skipped). Applied on every page by `PeopleScheduleSync` in the app shell (with days off, which before only reached the plan after opening My People). Leveled people only; the planning day stays off on the board
- [x] 8. End-to-end tests, Help and user guide: e2e adds a Backend developer at home on the test squad (`e2e-` id, example.com email, removed by cleanup) and checks *Needs a level* → EM sets the level → counted on Capacity and My People; Help and `docs/USER_GUIDE.md` have a Capacity how-to

### Already done (Dec 2026)

- ✅ Sessions locked to the squad chosen at sign-in; unused routes, components and the identity service removed.
- ✅ Dead code removed; sprint history kept forever; Jira URL restricted to `*.atlassian.net`.
- ✅ Server-side sprint guard; safe error messages (`PublicError`); request size limits; JQL escaping.
- ✅ Shared sprint settings (super admin) with apply now / from next sprint.
- ✅ New Sprint resets everyone to full capacity; capacity capped at the sprint's real total.
- ✅ Local development and Preview on a separate staging database.
- ✅ 401 when signed out and 403 for a squad outside the session on every route (14 Dec).
- ✅ Shared calendar rules, mobile apps and story statuses edited by the super admin (14 Dec).
- ✅ Squad ids from squad names, with a one-time migration for the `squad-N` ones (14 Dec).
- ✅ End-to-end tests (API + browser) and a load test on the staging database with Jira blocked (14 Dec).
- ✅ Company data removed from code and migrations; no mobile apps built in (15 Dec).
- ✅ Capacity: Senior engineering manager is a fifth level (migration `20261216100000` adds the enum value; lists saved before give senior EMs the EM hours until a super admin sets them); engineering managers and senior EMs count reserved activities only; Jira hours read every open-sprint issue of the squad in the counted statuses (development → assignee, testing → QC engineer, parents through their sub-tasks) (16 Dec).
- ✅ Hours step by step and day by day: click a person's Reserved hours on Capacity or My People. Step by step: sprint → days off → days worked → each meeting and when it happens → Jira → hours left. Day by day: each working day's meetings and the hours free for tasks (days off shaded); the free hours minus the task hours give the hours left. A day off on the planning day drops that day's meetings, so the day is counted once (8 h under Days off), not twice (16 Dec; layout 19 Dec).
- ✅ Planner estimates on Capacity: as soon as stories are estimated in the planner, each person's development hours (shared by the developers of that part) and QC hours (shared by the QC engineers) count, using the remaining hours after Mark progress or the EM-confirmed remaining hours; integration and buffer hours do not. A story's hours of a kind come from the planner until Jira has hours of that kind for it, then from Jira: never both. The Capacity table, cards, usage bar (violet) and the step-by-step view show planner and Jira hours apart, with the planner stories listed. Migration `20261219100000_capacity_jira_story_keys` adds the optional `storyKeys` column; reads saved before it treat every story with a Jira key as Jira's until the next refresh (19 Dec).
- ✅ New squad icon set, in themed groups in the picker: Ideas 💡🧠🚀🔬 · Money 💰💳💵🏦 · Growth 📈🌱🌳🎯 · Delivery 🛵🚚📦🗺️ · Building 🧩⚙️🔌🤝 · Reach 📊🌍🛡️🧭 (hover shows each icon's name). A squad whose saved icon is not in the set shows the group avatar 👥 until a new one is picked (19 Dec).
- ✅ Database connections on slow links: each address of the database host gets 2.5 s to connect instead of Node's 250 ms (`src/lib/db/connectTimeout.ts`, applied in `createPrismaClient`). On a slow connection the short default made queries fail with ETIMEDOUT at random (for example an empty Access Control); fast links are not affected (19 Dec).
- ✅ `CLAUDE.md` (21 Dec): project rules, code map, commands, checks by size of change, owner decisions and a pointer to the open items below.
- ✅ Sprint settings (21 Dec): Squad → Sprint is now **Sprint settings**, in six sections that start hidden, each with Show/Hide, a one-line summary and tags for who it is for and whether you can edit it; Show all / Hide all at the top. Shared settings are grouped (working time, weekend as day chips, releases, public holidays) and this squad's sprint shows as fact cards. Release ordering is now super admin only (the EM board-save check refuses it: `sharedSettingsViolations`). Squad page title boxes are readable in dark mode.
- ✅ Reserved activities: a new "One day of the sprint" choice puts the whole activity on the working day you pick (day 1 = first working day; a day past the sprint's end becomes the last day), e.g. a 1-1. Activities are ordered and grouped by when they happen (last day → planning day → one day → every day → spread) in Squad → Sprint and in each person's Reserved breakdown, with the hours of each group; ↑/↓ move within a group; hours under an hour also show in minutes (0.5 h a day = 30 min a day). The list scrolls in its own box under a fixed header row (Activity, Group, Applies to, When, the levels, Notes). Stored in the same JSON list (`day` field), no migration (19 Dec).
- ✅ Capacity: when the squad's sprint has ended, a warning links to Start New Sprint on the Dashboard (Capacity still shows the old sprint); each person's Days off shows "+N after this sprint" for working days off after the sprint, with the dates on hover (`daysOffAfterSprint` in `squadCapacity.ts`; the dashboard's sprint-ended check is shared as `useDaysPastSprintEnd`) (19 Dec).
- ✅ Status rename without a false "Needs push" (A-11, 21 Dec): renaming a story status in Sprint settings also renames it in each Jira-linked story's stored copy of what Jira last held, in the same save, so those stories no longer show "Needs push" until the next pull. No migration.
- ✅ Owner's 16-point list (21 Dec): **Other squad's stories** are removed from the board (soft delete) when Jira's Squad field names another squad, checked on Dashboard open, every 3 hours, on Pull and for every new link (a typed, pasted, bulk-inserted or imported link to another squad's story is cleared from the row); Push refuses them on the server; a message lists them (`useJiraSquadCheck`, `POST /api/tracker/stories/squads`, `storySquads.ts`). **Jira push errors** show Jira's own reasons. **QC not in your people**: clearer Pull message and a mark in the story's QC cell. **Default sort**: Production → Ready for Production → UAT → Staging first, then the previous order. **Estimates**: the summary area opens that row's editor; Bug/Task/Technical Task rows added in the planner can be edited until linked to Jira. **Needs push** hover text is short. **Pull all** clears the pull banner. **Reserved activities**: several tracks per activity (stored as `tracks`; lists saved with one `appliesTo` track are read as before), day buttons for one-day activities, each person's breakdown explains every line (spread hours minus days off) and sums up free − tasks = left. **Sprint settings**: a super admin edits this sprint's start and end dates; a squad whose working day differs from the shared one shows both. **My People**: the EM box no longer overlaps; senior EMs get the same box. Capacity 🔋 and Timeline 📅 icons; the sidebar Squad entry only opens its list. No migration.
- ✅ Zero-hour tickets and notifications (21 Dec): the Zero-hour list is grouped by story (each story once, its 0-hour sub-tasks under it, "hours set" when only the sub-tasks are missing hours), covers every sprint of the squad with a tag on stories outside the open sprint (closed sprint, future sprint, no sprint), and leaves out Blocked and Production stories and sub-tasks. Every notification that stays on screen has a × to close it (the "stories removed from this board" notice, the "Jira has new/changed stories" notice and the Access Control messages had none).
- ✅ 1-1 day per person (21 Dec): a new When choice, **Each person's 1-1 day**, puts an activity on each person's own 1-1 day, and an EM's per-team-member hours on each member's day (members who share a day add up). The squad's EM (or a super admin) picks each home person's day under **Capacity → 1-1 days**; it is a working day number of the sprint and stays from sprint to sprint. No pick = the last working day of the sprint's first week (before its first weekend; a sprint that starts on the last working day of a week takes the end of the next week). Borrowed people keep their home squad's day. Migration `20261221100000_person_one_to_one_day` adds `PersonHome.oneToOneDay` (nullable, no data changed); `PUT /api/people/one-to-one-day`.
- ✅ Fake Jira for the tests (T-8, 21 Dec): Push, Pull and sub-tasks run end to end in `npm run e2e` against an in-memory Jira on localhost (`e2e/support/fakeJira.ts`); the live Jira is still never called. The Jira site fallback ("any configured squad") and the new-squad Jira template now skip `e2e-` test squads. P-9: `db_pool_wait` log (see §17). A-12 closed.
- ✅ Last touches (21 Dec): **All sub-tasks** show in a story's sub-task list after Pull, not only the [FE]/[BE]/[Android]/[iOS] ones; the others have a dashed border and are not counted in hours or pushed (migration `20261221180000_jira_other_subtasks` adds the nullable `TaskJiraLink.otherSubtasks`, no data changed). **No 200-story cap** when finding EM/PM stories: every page Jira returns is read, so every error and warning shows. **Stories in Jira messages open Jira**: in the Pull/Push errors, warnings and info, and in the "stories removed from this board" notice, a story with a link opens its Jira issue. **Add / Edit person** names the missing fields (email, Jira name, title, home or follow-up squad, Jira account) when Save is pressed instead of a greyed-out button.
- ✅ Readability (22 Dec): **Vacations** bars use pale colours with dark text (a stronger edge marks where each vacation starts) and weekends look disabled (grey with a light hatch), also in Sprint settings → Who is off. **Reserved activities**: each When group (last day, planning day, one day, 1-1 day, every day, spread) has its own pale colour, and the 1-1 day group links to Capacity → 1-1 days; Capacity explains how to turn the per-person 1-1 day on when no activity uses it. **Capacity breakdown**: the Reserved hours open from a rounded chip with a turning chevron (Capacity table and My People); step by step is a ledger with −/= signs and the usage-bar colours, details on their own line, and a highlighted Hours left; day by day shows the weekday, Day off / Planning / Last day / 1-1 labels, a bar per day and grey weekend rows; **Show meetings / Hide meetings** (hidden by default) lists each meeting in its group colour and adds the per-day meetings. **Delivery**: hours are labelled as estimated (page, totals, Excel); reading the actual fields is J-2 in §17. No migration.
- ✅ Push with no issues (29 Dec): production Push showed warnings (Review Time empty, a sub-task with no way from Production to Done, a walk stuck in Pending Bug Fixes). Now: (1) **Check before Push**: before anything is sent, the planner reads each story's and sub-task's Jira transitions (`POST /api/tracker/stories/hours-check` now returns `{ stories, problems }`; `Tracker.stories.checkPush`). A status Jira offers no way to, or a story that could not be checked, stops the whole Push: nothing is sent and the dialog lists each problem with the statuses Jira does offer. **Push without hours** is removed: every empty hours box must be filled. (2) **Sub-tasks follow the story**: Production or Done → every open sub-task to Done (Production when its workflow has no Done, read once per project from Jira and cached 10 minutes); Closed → sub-tasks Closed; the J-1 hours ask uses the same goals. (3) Status walks go step by step the way Jira allows and never step into **Pending Bug Fixes**. No migration.
- ✅ Updates log and blocked sub-tasks (29 Dec, team request): each story on the Dashboard has a 📝 chip with its number of updates (short notes, up to 280 characters, kept in the app, not Jira): hover shows the latest, click opens the list and a box to add one. Anyone signed in to the squad writes, reviewers included; the writer, the EM or a super admin deletes (soft delete). An open story that had updates but none for 5 working days (weekends and holidays skipped) shows ⚠ Nd; **Sort → Last update** (oldest first, each story on its own) and a **⚠ No update** filter button. A sub-task Blocked in Jira (last Pull or Push) shows ⛔ N sub-task(s) blocked under the story's status, and the EM (or a super admin) is asked **Make story Blocked?**: Yes sets Blocked; No is remembered for everyone until another sub-task gets blocked. The list reloads when the squad opens and when the tab comes back after a minute. Migration `20261229120000_story_updates` adds the tables `StoryUpdate` and `StoryBlockedAck` (new tables only, no data changed); routes `GET/POST /api/board/story-updates`, `DELETE /api/board/story-updates/{id}`, `PUT /api/board/blocked-ack`. Zero-hour list: Staging, UAT and Ready for Production stories and sub-tasks are left out too.
- ✅ Messages and story buttons (30 Dec, owner request): (1) every browser pop-up (21 of them: messages, yes/no questions and typed values such as Add tag or Set buffer hours) is now an in-app box over the page, with a red button for remove, hide and restore; (2) the blocked sub-tasks flag opens a dialog that lists the blocked sub-tasks and asks the EM **Block story** or **Keep status**, instead of small Yes/No buttons in the status cell; (3) **💬 Jira comments** (was "Comments") and **📝 Updates** (with its count, and **⚠ N days** when stale) are square buttons on their own line, so they no longer look like the tags.
- ✅ One planning day per sprint (24 Dec): a sprint longer than two weeks used to get a second planning day 14 days after the first (e.g. 27 Dec in a 13–31 Dec sprint), with no planning meeting on it: the board booked no stories that day and Capacity took what its small meetings left off each person ("Planning day, no story work", about 6.5 h). Now a sprint has one planning day, the first, with the Sprint planning meeting; the mid-sprint day is a normal working day with its usual meetings (story work on the board, free hours on Capacity). After the sprint window the 14-day cycle is unchanged, so work that runs past the sprint end still skips the next sprint's planning day (`isPlanningCycleSunday` in `calendar.ts`). Two-week sprints don't change. No migration, no data changed.
- ✅ Actual hours field ids per squad (24 Dec): the Jira field ids of Development Actual, Testing Actual and Review Time in Hours now belong to each squad, like the estimate fields. **Squad → Jira fields** has a **Hours fields** section with two columns, **Estimate** and **Actual**, then **Story fields** (QC engineer, product manager, branch). **Squad → Sprint settings → Jira hours fields** keeps only the shared parts (the statuses each field is needed for, and **Expected review time**), marks each field **Estimate** or **Actual**, and links to Squad → Jira fields for the ids. Delivery and Push read the squad's ids (`jiraHoursFieldIds` in `transitionHours.ts`); a squad with none falls back to the older shared ids, if any were saved. Ticking a status no longer needs a shared id. Migration `20261224120000_squad_actual_hours_fields` adds three nullable `SquadJiraConfig` columns (`developmentActualFieldId`, `testingActualFieldId`, `reviewTimeFieldId`); no data changed.
- ✅ Neutral test data (24 Dec): Jira keys and names in unit tests and code comments that may be real company data are now placeholders (`BR-…` → `ABC-…`, or `XYZ-…` where a file already used the same `ABC-` number; `VEN-…` → `DEF-…`; the example group `MMT` → `GRP`). Tests and comments only: no app behaviour changed.
- ✅ Delivery actual hours (J-2, 22 Dec): each Delivery row has an **Actual hours** column beside **Estimated hours**. Estimated = Dev + Test estimate + **Review expected**, a share of the development estimate (Jira has no review estimate field; 10% by default, the super admin changes it under **Squad → Sprint settings → Jira hours fields → Expected review time**). Actual = Development Actual + Testing Actual + Review Time, read from the field ids in the same section (a ticket with its own field empty takes the sum of its children in this squad, like the estimates). Each row and the totals at the top show **+N h over** (red) or **−N h under** (green); the column sorts by the actual total. The Excel has matching columns (est. dev/test/review/total, actual dev/test/review/total, over/under, coloured) and summary lines. The Sprint settings section is renamed **Jira hours fields** (was "Jira hours on status changes"). The review share is stored in the existing `BoardSettings.jiraHoursRules` JSON: no migration.
- ✅ Jira hours on status changes (J-1, 21 Dec): a new shared section, **Squad → Sprint settings → Jira hours on status changes** (everyone sees it; the super admin edits it), holds the Jira field ids of Development Actual, Testing Actual and Review Time in Hours (the estimates use each squad's own fields) and, for each of the five hours fields, the statuses Jira won't enter while it is empty (Done is always offered, since sub-tasks close as Done on a Production push). Before a Push, the planner checks the stories whose status changes and lists the empty values per story and sub-task in a dialog: **Push with these hours**, **Push without hours** (the rest is pushed; Jira's reason shows for each refused status change) or **Cancel**. A story's actual and review hours are always the sum of its sub-tasks; a Production push also asks what each open sub-task needs to close as Done. Nothing is checked or asked until the super admin sets the rules. Migration `20261221200000_jira_hours_rules` adds the nullable `BoardSettings.jiraHoursRules` (no data changed); routes `GET/PUT /api/settings/jira-hours` and `POST /api/tracker/stories/hours-check`.
- ✅ Dashboard table split (A-10, 21 Dec): `TaskTable.tsx` 2,116 → 1,377 lines. Its filters, popups, pull banner, "needs push" and PM flags are hooks in `src/components/tasks/taskTable/use*.ts`; nothing changes on screen. `npm run lint` is now clean.
- ✅ Capacity review fixes (19 Dec): planning days (every one in sprints longer than two weeks) have no story work, so what their meetings leave is not counted as free (shown as "Planning day, no story work"); someone off the whole sprint is not flagged; a sprint with no working days has no meetings; Jira hours are read for the squad's current sprint (the one most board stories are in) instead of every open sprint; a saved Jira read older than the sprint start is read again by itself; a slow load no longer overwrites a fresh refresh; lent hours show when they were read; boards take lent hours off home people and give borrowed people only the hours their squad was given, skipping their home days off; tiny remainders show as 0 h; the person dialog explains why past-development stories still count on Capacity.
- ✅ Squads with no icon picked show the group avatar 👥 (in Add squad and Edit squad you pick an icon or leave the avatar) (16 Dec).
- ✅ Vacations page: month calendar with a colour per person, connected bars for each vacation, the current sprint highlighted, today circled, and hover to focus one person (16 Dec).
- ✅ Squad icons: the super admin picks each squad's icon from a fixed set of 24 in Access Control → Edit squad; an icon used by one squad is greyed out for the others (unique in the database). Squads without one show the group avatar 👥. Migration `20261216110000_squad_icon` adds the optional column (16 Dec).
- ✅ Notifications float in the bottom-right corner instead of pushing the page down: the save status, Jira pull/push results and suggestions, board actions, My People, Access Control, Jira settings and the settings forms (16 Dec).
- ✅ Capacity and My People: the free hours (or hours over) are written above each usage bar (16 Dec).
- ✅ Capacity: a day off also drops that day's reserved activities (a day off on the planning day costs 8 h, not 16); the vacation dialog, My People and the person dialog count days off like the Capacity page (planning day counted) and show the whole vacation too (16 Dec).
- ✅ A super admin lands on the squad picked at sign-in, not the one remembered from the last visit; the sidebar keeps its full menu height (scrolls instead of drawing the Appearance panel over the Squad menu) and its footer stays at the bottom when the Squad menu opens (16 Dec).

### Security

| ID | Priority | Issue | Fix |
| --- | --- | --- | --- |
| S-1 | **Critical** | ✅ Turning off access, changing a role or squad, or removing a person now signs them out | `SessionVersion` bump in `user-management` PATCH and `user-management/person` POST/DELETE |
| S-2 | **High** | ✅ The last active super admin can no longer be disabled, demoted or removed | `assertActiveSuperAdminRemains` in `src/lib/access/registry.ts` |
| S-3 | **High** | ✅ Sign-in rate limits are counted in Postgres, so every Vercel instance shares one count. Keys are stored hashed (no IPs or emails); if the database is down it falls back to the per-instance counter | `consumeSharedRateLimit` in `src/lib/security/rateLimit.ts`, table `RateLimitBucket` |
| S-4 | **High** | ✅ `GET /api/access` and `GET /api/people` no longer write. The old one-time backfills had nothing left to do on staging or production and were removed; the Access save still creates missing profiles | Done |
| S-5 | Medium | ✅ Nonce-based CSP set per request in the proxy; scripts need the nonce, the browser may only connect to this site. Checked on a production build: every script carries the nonce and the page runs with no CSP errors | `src/lib/security/csp.ts` |
| S-6 | Medium | ✅ The session check fails closed: a known revocation applies even when the database is down, and a session not checked for 15 minutes is treated as revoked. Short outages (a database waking up) keep people signed in | `revokedWhenCheckFails` in `src/lib/authz/sessionRevocation.ts` |
| S-7 | Medium | ✅ A Jira token unused for 14 days (twice the session idle limit) is treated as gone and cleared; other expired tokens are cleared at each sign-in | `JIRA_TOKEN_TTL_MS` in `src/lib/authz/jiraAccountsStore.ts` |
| S-8 | Medium | ✅ (code) Key rotation: tokens are read with the current key, the previous key or `AUTH_SECRET`, and re-encrypted under the current key on use. **Owner action:** set `JIRA_TOKEN_ENCRYPTION_KEY` in Vercel (Production and Preview) to a new random value | `src/lib/crypto/secretBox.ts` |
| S-9 | Medium | ✅ (part 1) `npm audit fix` within the current majors: Next.js 16.2 → 16.5.1 (closes the critical remote-code-execution advisories), zod, postcss, sharp, nanoid. Dependabot added. ✅ (part 2) Prisma 6.19 → 7.10 (pg driver adapter). `npm audit` reports 0 vulnerabilities: `package.json` `overrides` pin fixed versions only under the package that needs them (`effect` 3.22.6 for the Prisma CLI; `uuid` 11, `unzipper` 0.12.5 and `glob` 14 for `exceljs`, whose last release is 4.4.0). Excel writing was checked after the change. Rechecked 21 Dec: a new moderate `semver` advisory (only under the ESLint tools, not in the app) fixed with `npm audit fix` (6.3.1 → 6.3.2, 7.7.4 → 7.8.6); `next-auth` 5 is still beta (5.0.0-beta.32, the one we use), `exceljs` has no release after 4.4.0 and the Prisma CLI is unchanged, so the overrides stay. Still open: `next-auth` stable when released | Remove each override once its parent package ships the fix; replace `exceljs` if it stays unmaintained |
| S-10 | Low | ✅ API writes (POST/PUT/PATCH/DELETE) from a browser on another site are refused with 403 | `src/lib/security/sameOrigin.ts`, `src/proxy.ts` |
| S-11 | Low | ✅ Validation errors list only the failed field names (`validationError`); no route sends Zod `details` any more | Done |
| S-12 | Low | ✅ The Excel export body is checked with a Zod schema and the filename is built only from validated dates | `src/app/api/tracker/delivery/route.ts` |
| S-13 | Low | ✅ Push and Pull use the squad's own Jira site | `syncTaskToJira` / `syncTaskFromJira` take the squad |
| S-14 | Low | ✅ The logger redacts every field: emails masked, secret-named fields and token-like strings removed, text cut at 500 characters | `src/lib/logging/redact.ts` |

### Data integrity

| ID | Priority | Issue | Fix |
| --- | --- | --- | --- |
| D-1 | **Critical** | ✅ Squads and people can no longer be permanently deleted. Squads are hidden (Hide / Restore) and people removed (Remove / Restore); history and stories are kept. A registry save soft-deletes people missing from it instead of erasing them | Permanent-delete routes, buttons and helpers removed |
| D-2 | **Critical** | ✅ Removing a person never deletes their home record, so their vacations and borrows survive. People leave a squad through Access (soft remove) or a home move; the unused `releaseMembership` helper was removed with its old route | `src/lib/planner/personRoster.ts` |
| D-3 | **High** | ✅ The board save relinks the Jira assignee map and Access users in one statement each (this also removed a per-person query loop) | Done |
| D-4 | **High** | ✅ Server-side people changes (borrow, add person, home moves, Jira renames) now bump the board version, so a stale tab gets 409 instead of overwriting them. The tab that made the change keeps working without a false conflict | `src/lib/planner/boardVersion.ts` |
| D-5 | **High** | ✅ Start New Sprint is one request (`POST /api/board/sprints`): the archive and the new board are saved in one transaction, after the version check and the sprint guard, so both happen or neither does. A repeated archive of the same board returns the existing one. The new board is still built in the browser (same rules as before) and checked by the server guard | `src/lib/history/archive.ts`, `inTransaction` in `writeSquadPlannerState` |
| D-6 | Medium | ✅ Board saves take a per-squad lock first (`pg_advisory_xact_lock`), so two first saves of a new squad no longer race: the second waits and gets 409 | `writeSquadPlannerState` |
| D-7 | Medium | ✅ Tasks and people keep their board order through an explicit `position` column | Migration `20261213210000_board_positions` |
| D-8 | Medium | ✅ `GET /api/access` returns `registryVersion`; the Access save sends it back and gets 409 if someone else changed Access in between. Both reads skip the 30 s cache. Saves without a version still work | `src/lib/access/registryVersion.ts` |
| D-9 | Medium | ✅ (database steps) Choosing a home squad and moving a person's home now run in one transaction each (home, borrows, roster rows, assignee map, Access user). Flows that call Jira between database steps (add person, grant access) are not wrapped, because a transaction must not stay open during a Jira call; they already undo their own partial writes on failure | `personRoster.ts`, `setPersonHomeSquad.ts` |
| D-10 | Low | ✅ `TaskEstimatedBaseline`, `TaskNeedRemark` and `DashboardTaskOrder` now have a foreign key to their story (`ON DELETE CASCADE`). Checked first: no orphan rows on staging or production, so no data was changed | Migration `20261213240000_task_row_foreign_keys` |
| D-11 | Medium | ✅ Squad ids come from squad names: new squads get one when created (`src/lib/access/squadId.ts`); migration `20261214130000_squad_ids_from_names` renamed the `squad-N` ones (all foreign keys cascade). Checked first with a rolled-back dry run on staging: every table moved with its squad. Everyone is signed out once | Done |

### Performance

| ID | Priority | Issue | Fix | Expected gain |
| --- | --- | --- | --- | --- |
| P-1 | **High** | ✅ The board save writes only rows that changed (no change = no row writes); large changes (over 25 rows) are rewritten in bulk. Removing `pgbouncer=true` from the pooled URL also made inserts about 17x faster | `src/lib/authz/boardRows.ts`, `src/lib/db/poolConfig.ts` | Much faster saves, fewer conflicts |
| P-2 | **High** | ✅ Added indexes: `JiraAccount.accountId`, `JiraAssigneeMap.jiraAccountId`, `TaskAssignee.resourceId`, `JiraAssigneeMap.resourceId` | Migration `20261213200000_add_lookup_indexes` | No table scans on save and person lookups |
| P-3 | **High** | ✅ PM flags refresh 800 ms after link edits settle, ask Jira only about new links, and apply in one store update | `taskTable/useSquadPmFlags.ts` | Fewer Jira calls and re-renders |
| P-4 | Medium | ✅ Read-only polling sends the board version (`If-None-Match`); an unchanged board answers 304 without reading the board. Hidden tabs do not poll and refresh when shown; a full reload still happens every 5 minutes | `PlannerServerSync.tsx`, `GET /api/board` | Less traffic |
| P-5 | Medium | ✅ The per-user `updateMany` loop in the board save is one statement; the Access save writes only new or changed squads (no upsert per squad); "Add to Jira sprint" moves up to 50 stories per Jira call and retries one by one only when a batch is rejected | `registry.ts`, `jiraSprintRemote.ts` | Fewer round trips |
| P-6 | Medium | ✅ The 12 dashboard dialogs load with `next/dynamic` on first open. `TaskTable` is split into `taskTable/` modules (helpers, parts, Jira requests and sync, story dialogs, toolbar menus, the row, its estimate cells, the header, the toolbar, the dialogs, Jira push/pull and the bulk actions): 4,620 → 2,116 lines; no module over 750. Then its state and effects moved into hooks (A-10): 2,116 → 1,377 lines | Done | Smaller first load |
| P-7 | Medium | ✅ The board is written to localStorage at most every 500 ms (pending writes flushed when the tab is hidden or closed). The stored content is unchanged, so a reload still restores the board | `src/store/throttledStorage.ts` | Smoother typing |
| P-8 | Low | ✅ Dropped five indexes that were prefixes of a unique index (`Task.squadId`, `TaskTag.taskId`, `TaskAssignee(taskId, role)`, `SquadHoliday.squadId`, `TaskEstimatedBaseline.squadId`) | Migration `20261213230000_drop_redundant_indexes` | Cheaper writes |
| P-9 | Low | ⏳ 5 database connections per server instance (Vercel scales out with more instances). 21 Dec: the pool is built in `createPrismaClient` and logs `db_pool_wait` (wait in ms, pool size, busy and waiting counts; no query or data) when a request waited 0.5 s or more because every connection was busy, at most once a minute per instance | Raise `connection_limit` only if production's logs show `db_pool_wait` often |
| P-10 | Low | ✅ Closed by the owner (22 Dec): load numbers from a PC include about 90 ms per query to the database, which is enough for now | Run the load test from the production region only if production gets slow |

### Endpoints and errors

| ID | Priority | Issue | Fix |
| --- | --- | --- | --- |
| E-1 | **High** | ✅ Every route is wrapped in `withRoute()`: no route can return a non-JSON 500 any more | Done |
| E-2 | **High** | ✅ Pull no longer returns raw internal error text | `pullFailureResponse` uses `toErrorResponse` |
| E-3 | Medium | ✅ One error map (`toErrorResponse`) and a fixed `code` on every error response (section 12). Route catch blocks no longer pick their own status: generic failures are 500, only database outages are 503. Domain errors thrown with a status are now `PublicError`, so their message is shown instead of a generic one. `publicErrorResponse` removed | Done |
| E-4 | Medium | ✅ Server catches that fall back to a default now log the failure (`logHandledError`): Jira provisioning, squad PM and EM lookups, Jira user email lookup, app config reads, person sync, token decryption. The fallbacks themselves are unchanged | Done |
| E-5 | Medium | ✅ New layout without verbs in paths: `/api/board`, `/api/people/vacations`, `/api/people/borrows`, `/api/access`, `/api/settings/*`, `/api/tracker/*` (section 11). Old paths removed after the move. The squad stays in the `x-squad-id` header (checked against the session) instead of the path | Done |
| E-6 | Low | ✅ One squad-id reader (`getSquadIdFromRequest`) and one super-admin check (`isSuperAdminAccess`) in `src/lib/access/server.ts`; the route copies are gone (`isUnrestrictedUserManagement` stays for client code) | Done |
| E-7 | Medium | ✅ Starting a sprint (or archiving to History) without a sprint start date answered 500; it is now a 400 (found by the end-to-end tests) | `historyWriteSchema` in `src/lib/validation/apiBodies.ts` |
| E-8 | Low | ✅ A refused board read (403) is no longer logged as a server error | `src/app/api/board/route.ts` |


### Architecture and code quality

| ID | Priority | Issue | Fix |
| --- | --- | --- | --- |
| A-1 | Medium | Jira is not swappable (see section 14) | ✅ Wrapped: `Tracker` interface (sign-in included), `@/lib/tracker` and `@/lib/tracker/shared` are the only way in, enforced by ESLint; one Jira client. Sign-in stays Jira API key while Jira is used. The steps for another tool are the TODO list in section 14 |
| A-2 | Medium | ✅ (parts 1–5) No squad id is built into the code. A super admin edits, under Squad → Sprint settings: weekend days (the release warning and the planning day follow from them) and the production cutoff and next-day release times (same apply mode as the hours); the mobile apps (rename, add, hide; stored ids never change); the story statuses (names match Jira, each behaves like a built-in status; a rename also renames stories and their stored Jira copy). Squad ids come from squad names (new squads, and a one-time migration for the `squad-N` ones) | Settings edited by the super admin |
| A-3 | Medium | ✅ One person service: routes use `@/lib/people` (join, borrow, move home, choose home, Access person, days off). The PersonHome row is written only by `src/lib/people/personHomeStore.ts`, enforced by ESLint. One Jira client (`jiraFetch` / `jiraAgileFetch`). Each flow keeps its own rules | Done |
| A-4 | Medium | ✅ `deliveryReport.ts`, `bulkTaskPaste.ts`, `squadStorage.ts`, `engine.ts`, `pullFromJira.ts`, `deliveryReportFetch.ts`, `usePlannerStore.ts` (→ `store/planner/`, task and people actions as slices: 860 → 430 lines), `TaskTable.tsx` (→ `taskTable/`), and the My People, Delivery and User Management pages are split into modules (pure moves) | Done |
| A-5 | Medium | ✅ Replaced by the Capacity page: reserved activities per level take the place of the development-hours split. The setting is gone from the app; the unused `SprintSettings.devHoursPerDay` column is kept (no destructive migration) | Done |
| A-6 | Low | ✅ Every exported function has a short doc comment and every file has a header (155 functions, 54 headers added; comments only) | Keep it up in new code |
| A-7 | Low | ✅ All 33 fixed: the frozen "needs push" order is now state, so nothing reads a ref while rendering | Done |
| A-8 | Medium | ✅ The Delivery report groups statuses through the saved status list: an added or renamed status counts as the built-in status it behaves like | `normalizeStatus` in `src/lib/integrations/jira/delivery/statuses.ts` |
| A-9 | Low | ⏳ `pg` deprecation warning (two queries on one connection) comes from Prisma's driver adapter, not our code. Rechecked 22 Dec: `@prisma/adapter-pg` 7.10.1 and `pg` 8.23.1 are the latest releases (Prisma 8 is only a release candidate), so nothing to change yet | Recheck when upgrading Prisma or `pg` |
| A-10 | Low | ✅ `TaskTable.tsx` 2,116 → 1,377 lines: filters, popups, the pull banner, "needs push" and the squad's PM flags moved into hooks in `taskTable/` (`useStatusTypeFilters`, `useOwnerFilter`, `useSquadPmFlags`, `useNeedsPush`, `usePullSuggestion`, `useJiraPushPrompts`, `useStoryFieldsMenu`, `useBulkStoryMenu`, `useAssigneePicker`, `useMobileOptionsMenu`). Pure moves, no behaviour change; checked by the end-to-end tests | Done |
| A-11 | Medium | ✅ A status rename showed "needs push" on Jira-linked stories until the next pull: each story keeps a copy of what Jira last held, and that copy kept the old name. The rename now updates the copy in the same transaction (case ignored, swaps safe) | `writeBoardSettings` in `src/lib/settings/boardSettingsStore.ts` |
| A-13 | Low | ⏳ Delivery rows carry a `children` list that is always empty (each ticket is its own row) | Remove `DeliveryChildRecord` and the child-merge code; no behaviour change |
| A-14 | Low | ⏳ `vitest.config.ts` is ES module syntax loaded as CommonJS; Vite's coming native config loader will refuse it | Rename to `vitest.config.mts` |

### Docs and tests

| ID | Priority | Issue | Fix |
| --- | --- | --- | --- |
| T-1 | High | ✅ Board storage tests plus route tests for every API route (`src/app/api/**/route.test.ts`, shared helpers in `src/test/routeTestUtils.ts`): sign-in, roles, squad checks, validation, size limits and no leaked error text. ✅ End-to-end tests (API + browser) and a load test on the test database with Jira blocked (section 15) | Keep a route test with every new route; add an end-to-end test for every new flow |
| T-2 | Medium | ✅ Tests no longer use the company email domain, real people's names or real squad ids (neutral names, `@example.com`, squads `north` / `south` / `east`) | Done |
| T-3 | Medium | ✅ In-app Help (`HelpDocs.tsx`) matches the user guide: full role table, every page and Squad tab, shared development hours, no History limit, Delivery's worked rule and worklogs described as they work | Done |
| T-4 | Low | ✅ Migrations are kept as they are (owner decision: no squash). New schema changes are added as new migrations | Done |
| T-5 | Low | ✅ Old `docs/chatgpt-handoff-prompt.md` deleted | Done |
| T-6 | High | ✅ End-to-end tests: Playwright tests (38 when added; 54 on 22 Dec) on the staging database, `e2e-` data only, Jira blocked, settings restored (section 15) | `npm run e2e` |
| T-7 | Medium | ✅ Load and stress test: no failures at 50 readers + 2 writers; 10 saves from one version give 1 save and 9 conflicts | `npm run e2e:load` |
| T-8 | Low | ✅ Jira push, pull and sub-tasks end to end against the in-memory fake Jira (`e2e/support/fakeJira.ts`, `e2e/api/jira.spec.ts`), 21 Dec | Add a fake answer when Push or Pull starts calling a new Jira endpoint |
| T-9 | Medium | ✅ No company data in code or migrations (15 Dec): company issue-type names in migration `20261206180000` replaced with sample names (text only; databases untouched, `prisma migrate status` stays clean); built-in mobile apps removed; remaining real first names in tests replaced | Done |
| T-10 | Low | ⏳ The Delivery report is not covered end to end: the fake Jira answers only `parent =` and `key in (…)` searches | Add project search, changelog and sprint-list answers to the fake Jira, then a Delivery spec |

### Suggested order

1. ✅ **Batch 1 (Critical):** S-1, S-2, D-1, D-2, E-2
2. ✅ **Batch 2 (High, safe):** P-2, E-1 + E-3 (wrapper and error map), S-4, D-3, D-5 (part 1)
3. ✅ **Batch 3 (High):** S-3, P-1, P-3, D-4, T-1 (board storage), D-7, P-5 (part 1)
4. ✅ **Batch 4 (Medium):** A-2 settings, E-5 endpoint layout, P-4 to P-7, S-5 to S-9, A-3
5. ✅ **Batch 5:** A-1 tracker interface, A-4 splits, docs and comments, Low items
6. ✅ **Batch 6 (14 Dec):** API 401/403, A-2 settings and squad ids (D-11), A-8, TaskTable and store splits, T-6 and T-7, E-7 and E-8
7. ⏳ **Later:** P-9 (production logs), A-9 (waits on Prisma or `pg`), S-9 rest (`next-auth` stable, `exceljs`), A-13, A-14, T-10 (A-12 closed 21 Dec; T-8 and J-1 done 21 Dec; J-2 done and P-10 closed 22 Dec)

Each batch: explain → change → tests, typecheck, build → staging → merge to `master`.
