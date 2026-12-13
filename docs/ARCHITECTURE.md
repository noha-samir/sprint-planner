# Architecture

How Sprint Planner works inside. For setup, the API list, the database tables and the improvement plan, see the [README](../README.md).

---

## 1. Layers

```mermaid
flowchart TB
  ui[Pages and components<br/>src/app, src/components]
  store[Client stores<br/>src/store]
  engine[Schedule engine<br/>src/lib/scheduler]
  sync[Autosave and load<br/>src/components/sync]
  proxy[proxy.ts]
  routes[Route handlers<br/>src/app/api]
  access[Access checks<br/>src/lib/access, src/lib/authz]
  domain[Domain modules<br/>src/lib/planner, src/lib/history]
  jira[Jira client<br/>src/lib/integrations/jira]
  db[(Postgres via Prisma)]

  ui --> store --> engine
  store <--> sync
  sync --> proxy --> routes
  routes --> access
  routes --> domain --> db
  routes --> jira
  access --> db
```

| Layer | Rule |
| --- | --- |
| Components | Show data and call store actions. No `fetch` to the database or to Jira directly; they go through API routes |
| Store (`usePlannerStore`) | The board in memory. Every change goes through an action, which recalculates the schedule when needed |
| Schedule engine | Pure functions, no I/O. Same input, same output. Runs in the browser |
| Route handlers | Check the session and role, validate input, call domain modules, map errors |
| Domain modules | Business rules and database access. Files that import `server-only` must never be imported by client code |
| Jira client | The only code that calls Jira |

---

## 2. Client side

### Stores (`src/store/`)

| Store | Holds |
| --- | --- |
| `usePlannerStore` | Tasks, people, sprint config, planner meta, computed schedule and utilization. Persisted to localStorage |
| `useJiraSyncStore` | Push/pull state per story, banners |
| `usePlannerSaveStore` | Save status shown in the header |

`derive()` runs the full schedule and utilization after every change that affects dates; cosmetic changes (comments, tags) skip it.

### Load and save (`src/components/sync/PlannerServerSync.tsx`)

- On squad change: `GET /api/planner-state`, then hydrate the store.
- After an edit by someone who can write: wait about 900 ms, then `POST /api/planner-state` with the whole board and the version it was loaded at (`baseUpdatedAt`). Saves in one tab run one at a time.
- Read-only users reload every 30 seconds.
- On `409 STALE_WRITE`, the app reloads the server board.

### Schedule engine (`src/lib/scheduler/`)

| File | Job |
| --- | --- |
| `engine.ts` | `schedule()`: orders stories (replanned/testing first, then PO priority), places FE/BE/Mobile in parallel, then Integration → QC → Buffer → UAT → Production, per person, within capacity |
| `calendar.ts` | Working days (Sunday–Thursday), planning day every other Sunday, holidays, workday hours, production cutoff (16:00) and release time (10:00) |
| `statusReplan.ts` | Which phase a story restarts from, given its status |
| `remainingEffort.ts` | Remaining hours after Mark Progress |
| `capacityBreakdown.ts` | Total hours vs development hours (6 per day) |
| `utilization.ts` | Hours taken vs capacity per person and squad |
| `sharedSprintSettings.ts` | Shared settings type, defaults, validation, and applying them to a sprint config |

---

## 3. Server side

### Request path

1. `src/proxy.ts` runs first. `/api/auth/*` is public and rate-limited. Everything else needs a valid, non-revoked session: API calls get 401, pages redirect to `/sign-in`.
2. The route reads the session with `getSessionAccess()` (`src/lib/access/server.ts`) and the squad with `resolveRequestedSquadId()`. A non-admin can only reach the squad picked at sign-in.
3. The role check: `canReadFromSession`, `canWriteFromSession`, `canManageSprintFromSession`, or super admin. Jira routes use `requireReadAccess` / `requireWriteAccess` / `requireSuperAdminAccess` (`src/lib/integrations/jira/apiAuth.ts`).
4. The body is read with `readJsonBody()` (size limit) and validated with Zod.
5. Errors go through the shared error map (`withRoute` / `toErrorResponse`, section 5).

### Saving the board (`src/lib/authz/squadStorage.ts`)

`writeSquadPlannerState()` runs in one transaction:

1. `SELECT ... FOR UPDATE` on the squad's `SprintConfig` row, then compare `updatedAt` with `baseUpdatedAt` (409 if newer).
2. Sprint guard (`src/lib/planner/sprintLifecycleGuard.ts`): editors cannot change sprint dates, settings, Mark Progress or buffer hours; EMs cannot change shared settings.
3. Keep fields that a stale tab may not know about (Jira assignee and sprint, people with a home or borrow).
4. Write only what changed (`src/lib/authz/boardRows.ts` builds and diffs the rows): config and meta are upserted; holidays, baselines, remarks and dashboard order are rewritten only when they differ; people and tasks are matched by name / id, so unchanged rows are not touched, changed rows are updated in place, and a story's assignees, tags and Jira link are replaced only when they changed. Over 25 changed rows, the set is rewritten in bulk. Each row stores its board `position`.
5. Relink by name in one statement each: `TaskAssignee.resourceId`, `Resource.userId`, `JiraAssigneeMap.resourceId`.

### Board version for server-side people edits (`src/lib/planner/boardVersion.ts`)

Borrow, add person, home moves and Jira renames change `Resource` rows outside a board save. They call `bumpBoardVersion(squadId)`, so any tab still on the old version gets 409 instead of overwriting the change. The routes (`/api/people/borrow`, `/api/user-management/person`) wrap the work in `trackBoardVersions` and return `boardVersions`; the tab that made the change keeps the new version (`adoptBoardVersions` in the planner store) only when it had already seen the previous one.

### Rate limiting (`src/lib/security/rateLimit.ts`)

`consumeSharedRateLimit` counts sign-in attempts in the `RateLimitBucket` table with one atomic upsert per hit (fixed window, database clock, SHA-256 keys). If the database is unreachable it falls back to the in-memory, per-instance counter.

### Access (`src/lib/access/`, `src/lib/authz/`)

| Piece | Job |
| --- | --- |
| `registry.ts` | Squads, people and roles in the database (cached 30 s per server instance) |
| `control.ts` | `getCapabilities()`: what a role can do in the UI |
| `server.ts` | Session access for API routes |
| `sessionScope.ts` | Which squads a person can pick at sign-in, and the role on that squad |
| `resolveEntitlements.ts` | Squads and roles from the registry |
| `sessionRevocation.ts` | `SessionVersion` lookup and bump |
| `sessionJiraCredentials.ts`, `jiraAccountsStore.ts` | The person's Jira token (decrypted on the server only) |

### Shared sprint settings (`src/lib/planner/sprintSettingsStore.ts`)

- `readSharedSprintSettings()` / `writeSharedSprintSettings(input, apply)`.
- `apply = "now"` updates every squad's current `SprintConfig` and holidays in one transaction.
- `apply = "next_sprint"` only saves; each squad picks the settings up on Start New Sprint.
- `squadSprintCapacityHours(squadId)`: the squad's full sprint hours, used for new people and the capacity cap.

---

## 4. Jira integration (`src/lib/integrations/jira/`)

| Area | Main files |
| --- | --- |
| HTTP client, retries, errors | `client.ts`, `jiraErrors.ts`, `credentials.ts`, `apiAuth.ts` |
| Settings per squad | `configStore.ts`, `types.ts` |
| Search and JQL | `jiraSearch.ts`, `jql.ts` |
| Pull | `pullFromJira.ts`, `pullContext.ts`, `discoverSubtasks.ts` |
| Push | `pushSubtasks.ts` |
| Sprints | sprint helpers used by `sprints/add` and `sprints/clear` |
| People | `syncPersonAccount.ts`, `resourceJiraIdentity.ts`, `createMappedResource.ts`, `userSearch.ts` |
| Delivery report | `deliveryReport.ts`, `deliveryReportFetch.ts`, `deliveryReportExcel.ts` |

Every call uses the signed-in person's own Jira token. Site URLs are limited to `https://<name>.atlassian.net`.

---

## 5. Error model

- Every route handler is exported through `withRoute(event, fallback, handler)` (`src/lib/http/apiError.ts`). It turns any thrown error into a JSON error and adds a fixed `code` to every error response.
- `toErrorResponse()` is the single error map (PublicError, ZodError, bad JSON, Prisma not-found and busy, everything else hidden and logged).
- `PublicError` (`src/lib/http/publicError.ts`, safe to import on the client): a message plus an HTTP status, safe to show. Domain errors extend it: `AccessPersonError`, `PersonMembershipError`, `SetPersonHomeError`, `PlannerAccessCheckError`, `JiraApiError`.
- Response shape: `{ error: string, code: ApiErrorCode, ...extra }`. The codes are listed in the README (section 12).

---

## 6. Conventions

- TypeScript everywhere; Zod for every request body.
- Files that touch the database or secrets import `server-only`.
- Tests sit next to the code (`*.test.ts`), run with Vitest and a dummy database URL.
- Migrations are written offline and applied to staging before production.
- No company-specific values in code. Use settings or the database.
