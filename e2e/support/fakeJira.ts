/**
 * A small in-memory stand-in for Jira Cloud, used only by the end-to-end tests (T-8). The runner starts it on
 * localhost; the test server's network guard (blockNetwork.cjs) sends requests for FAKE_JIRA_SITE_HOST here, so the
 * app's real Jira code runs end to end without any Jira site or network. It answers the calls Push and Pull make
 * (issues, sub-tasks, JQL search, transitions, user search, sprint) and the ones the Delivery report makes (project
 * search with a Squad field, `parent in (…)`, board sprints, issue changelogs), and records every request.
 *
 * Tests drive it over HTTP: POST /__fake/reset with issues, users and transition rules; GET /__fake/state to read the
 * issues and the request log. All data is made up (ABC-1, Dev A, example.com).
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";

/** The made-up Jira site the e2e squad points at. Requests to it never leave the machine. */
export const FAKE_JIRA_SITE_HOST = "e2e-fake-jira.atlassian.net";
export const FAKE_JIRA_SITE_URL = `https://${FAKE_JIRA_SITE_HOST}`;
/** Field ids the e2e squad's Jira settings use. */
export const FAKE_JIRA_FIELDS = {
  developmentEstimate: "customfield_10010",
  testingEstimate: "customfield_10011",
  developmentActual: "customfield_10031",
  testingActual: "customfield_10032",
  reviewTime: "customfield_10030",
  /** Squad select field (Delivery and the Squad checks). */
  squad: "customfield_10040",
} as const;

/** The Squad option id of the e2e squad that has a Squad field set up (south), in the Squad field's shape. */
export const FAKE_JIRA_SQUAD_OPTION = { id: "20001", value: "E2E South" } as const;

/** Made-up people of the e2e squad, mapped to fake Jira accounts in its Jira settings. */
export const FAKE_JIRA_PEOPLE = [
  { accountId: "e2e-fake-dev-a", displayName: "Dev A" },
  { accountId: "e2e-fake-dev-b", displayName: "Dev B" },
] as const;

/** Workflow statuses the fake can move an issue to (any status to any other). */
export const FAKE_JIRA_STATUSES = [
  "To Do",
  "Ready for Development",
  "In Progress",
  "Ready for Review",
  "Ready for Testing",
  "Testing",
  "Staging",
  "UAT",
  "Ready for Production",
  "Production",
  "Done",
  "Blocked",
  "Cancelled",
];

/** An issue as a test seeds it. `fields` holds custom fields by id (e.g. estimates). */
export type FakeIssueSeed = {
  key: string;
  summary: string;
  status?: string;
  issueType?: string;
  /** Parent story key for a sub-task. */
  parent?: string;
  assigneeAccountId?: string | null;
  /** Original estimate in hours. */
  estimateHours?: number;
  fields?: Record<string, unknown>;
  sprint?: { id: number; name: string; state: "active" | "future" | "closed"; startDate?: string; endDate?: string } | null;
  /** When the issue was created (ISO); defaults to now. */
  created?: string;
  /** Status changes, oldest first, for the changelog (Delivery reads them). */
  history?: Array<{ at: string; from: string; to: string }>;
};

export type FakeUser = { accountId: string; displayName: string; emailAddress?: string };

/** What a test sends to /__fake/reset. `requiredFields` maps a status (any case) to field ids its transition needs. */
export type FakeJiraSetup = {
  issues?: FakeIssueSeed[];
  users?: FakeUser[];
  requiredFields?: Record<string, string[]>;
};

/** One recorded request. */
export type FakeRequest = { method: string; path: string; body: unknown };

type StoredIssue = {
  key: string;
  parent: string | null;
  status: string;
  issueType: string;
  summary: string;
  assigneeAccountId: string | null;
  estimateSeconds: number | null;
  fields: Record<string, unknown>;
  sprint: FakeIssueSeed["sprint"];
  created: string;
  history: NonNullable<FakeIssueSeed["history"]>;
};

/** The fake's state as /__fake/state returns it. */
export type FakeJiraState = {
  issues: Array<Omit<StoredIssue, "fields"> & { fields: Record<string, unknown> }>;
  requests: FakeRequest[];
};

const secondsFromEstimate = (value: unknown): number | null => {
  if (typeof value !== "string") return null;
  const hours = /(\d+(?:\.\d+)?)h/.exec(value)?.[1];
  const minutes = /(\d+)m/.exec(value)?.[1];
  if (hours === undefined && minutes === undefined) return null;
  return Math.round(Number(hours ?? 0) * 3600 + Number(minutes ?? 0) * 60);
};

const estimateText = (seconds: number): string => {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  if (hours && minutes) return `${hours}h ${minutes}m`;
  return hours ? `${hours}h` : `${minutes}m`;
};

const isEmpty = (value: unknown): boolean =>
  value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);

/** Start the fake on `port` (localhost only). */
export const startFakeJira = (port: number): Promise<Server> => {
  let issues = new Map<string, StoredIssue>();
  let users: FakeUser[] = [];
  let requiredFields: Record<string, string[]> = {};
  let requests: FakeRequest[] = [];
  let nextNumber = 1000;

  const store = (seed: FakeIssueSeed) =>
    issues.set(seed.key, {
      key: seed.key,
      parent: seed.parent ?? null,
      status: seed.status ?? "To Do",
      issueType: seed.issueType ?? (seed.parent ? "Sub-task" : "Story"),
      summary: seed.summary,
      assigneeAccountId: seed.assigneeAccountId ?? null,
      estimateSeconds: seed.estimateHours === undefined ? null : Math.round(seed.estimateHours * 3600),
      fields: { ...(seed.fields ?? {}) },
      sprint: seed.sprint ?? null,
      created: seed.created ?? new Date().toISOString(),
      history: seed.history ?? [],
    });

  const userRef = (accountId: string | null) => {
    if (!accountId) return null;
    const user = users.find((candidate) => candidate.accountId === accountId);
    return { accountId, displayName: user?.displayName ?? accountId, active: true };
  };

  const isSubtask = (issue: StoredIssue) => Boolean(issue.parent) && /sub-?task/i.test(issue.issueType);

  const childrenOf = (key: string) =>
    [...issues.values()].filter((issue) => issue.parent === key).sort((a, b) => a.key.localeCompare(b.key, "en", { numeric: true }));

  /** One field of an issue in Jira's response shape. */
  const fieldValue = (issue: StoredIssue, name: string): unknown => {
    switch (name) {
      case "summary":
        return issue.summary;
      case "status":
        return { name: issue.status };
      case "issuetype":
        return { name: issue.issueType, subtask: isSubtask(issue) };
      case "assignee":
        return userRef(issue.assigneeAccountId);
      case "parent": {
        if (!issue.parent) return null;
        const parent = issues.get(issue.parent);
        return parent ? { key: parent.key, fields: { summary: parent.summary, issuetype: { name: parent.issueType } } } : { key: issue.parent };
      }
      case "created":
        return issue.created;
      case "statuscategorychangedate":
        return issue.history.at(-1)?.at ?? issue.created;
      case "subtasks":
        return childrenOf(issue.key).map((child) => ({
          key: child.key,
          fields: { summary: child.summary, status: { name: child.status } },
        }));
      case "timetracking":
        return issue.estimateSeconds === null
          ? {}
          : { originalEstimate: estimateText(issue.estimateSeconds), originalEstimateSeconds: issue.estimateSeconds };
      default:
        return issue.fields[name] ?? null;
    }
  };

  const issueJson = (issue: StoredIssue, fieldNames: string[] | null) => {
    const names = fieldNames ?? ["summary", "status", "issuetype", "assignee", "parent", "subtasks", "timetracking", ...Object.keys(issue.fields)];
    return { id: issue.key.replace(/\D/g, ""), key: issue.key, fields: Object.fromEntries(names.map((name) => [name, fieldValue(issue, name)])) };
  };

  /** Apply a Jira `fields` object (create, edit or transition screen) to a stored issue. */
  const applyFields = (issue: StoredIssue, fields: Record<string, unknown>) => {
    for (const [name, value] of Object.entries(fields)) {
      if (name === "summary" && typeof value === "string") issue.summary = value;
      else if (name === "assignee") issue.assigneeAccountId = (value as { accountId?: string } | null)?.accountId ?? null;
      else if (name === "timetracking") {
        const seconds = secondsFromEstimate((value as { originalEstimate?: unknown })?.originalEstimate);
        if (seconds !== null) issue.estimateSeconds = seconds;
      } else if (!["project", "parent", "issuetype"].includes(name)) issue.fields[name] = value;
    }
  };

  const listIn = (raw: string) => raw.split(",").map((part) => part.trim().replace(/^"|"$/g, "")).filter(Boolean);

  /** The Delivery filters a JQL query carries: sub-tasks or not, and the Squad field (`cf[n] = "option"`). */
  const deliveryFilters = (jql: string, found: StoredIssue[]): StoredIssue[] => {
    const onlySubtasks = /issuetype\s+in\s+subTaskIssueTypes\(\)/i.test(jql);
    const noSubtasks = /issuetype\s+not\s+in\s+subTaskIssueTypes\(\)/i.test(jql);
    const squad = /cf\[(\d+)\]\s*=\s*"([^"]+)"/i.exec(jql);
    return found.filter((issue) => {
      if (onlySubtasks && !isSubtask(issue)) return false;
      if (noSubtasks && isSubtask(issue)) return false;
      if (!squad) return true;
      const value = issue.fields[`customfield_${squad[1]}`] as { id?: string } | null | undefined;
      return value?.id === squad[2];
    });
  };

  /**
   * Issues a JQL query finds: `parent = "KEY"`, `key in (…)`, `parent in (…)` and the Delivery project search
   * (`project = "KEY" … ORDER BY updated DESC`; its date and sprint terms are not checked). Anything else finds nothing,
   * so the Pull searches (ORDER BY key) keep finding nothing.
   */
  const search = (jql: string): StoredIssue[] => {
    const parent = /parent\s*=\s*"?([A-Z][A-Z0-9]*-\d+)"?/i.exec(jql)?.[1];
    if (parent) return childrenOf(parent);
    const parentList = /parent\s+in\s*\(([^)]*)\)/i.exec(jql)?.[1];
    if (parentList) return deliveryFilters(jql, listIn(parentList).flatMap((key) => childrenOf(key)));
    const keyList = /key\s+in\s*\(([^)]*)\)/i.exec(jql)?.[1];
    if (keyList) {
      return listIn(keyList).map((key) => issues.get(key)).filter((issue): issue is StoredIssue => Boolean(issue));
    }
    const project = /project\s*=\s*"([A-Z][A-Z0-9]*)"/.exec(jql)?.[1];
    if (project && /ORDER BY updated DESC/i.test(jql)) {
      return deliveryFilters(jql, [...issues.values()].filter((issue) => issue.key.startsWith(`${project}-`)));
    }
    return [];
  };

  /** Every sprint the seeded issues are in, by id. */
  const sprints = () => {
    const byId = new Map<number, NonNullable<StoredIssue["sprint"]>>();
    for (const issue of issues.values()) if (issue.sprint) byId.set(issue.sprint.id, issue.sprint);
    return [...byId.values()];
  };

  const send = (response: ServerResponse, status: number, body?: unknown) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(body === undefined ? "" : JSON.stringify(body));
  };

  const readBody = async (request: IncomingMessage): Promise<unknown> => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const text = Buffer.concat(chunks).toString("utf8");
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  };

  const notFound = (response: ServerResponse) => send(response, 404, { errorMessages: ["Issue does not exist or you do not have permission to see it."], errors: {} });

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? "/", "http://fake-jira");
    const method = request.method ?? "GET";
    const body = await readBody(request);
    const path = url.pathname;

    if (path === "/__fake/reset" && method === "POST") {
      const setup = (body ?? {}) as FakeJiraSetup;
      issues = new Map();
      (setup.issues ?? []).forEach(store);
      users = setup.users ?? [];
      requiredFields = Object.fromEntries(Object.entries(setup.requiredFields ?? {}).map(([status, ids]) => [status.toLowerCase(), ids]));
      requests = [];
      nextNumber = 1000;
      return send(response, 200, { ok: true });
    }
    if (path === "/__fake/state" && method === "GET") {
      const state: FakeJiraState = { issues: [...issues.values()].map((issue) => ({ ...issue, fields: { ...issue.fields } })), requests };
      return send(response, 200, state);
    }

    requests.push({ method, path: `${path}${url.search}`, body });
    const api = path.startsWith("/rest/api/3/") ? path.slice("/rest/api/3".length) : null;
    const agile = path.startsWith("/rest/agile/1.0/") ? path.slice("/rest/agile/1.0".length) : null;

    if (api === "/myself") return send(response, 200, { accountId: "fake-myself", displayName: "E2E Signed In", active: true });

    if (api === "/user/search" && method === "GET") {
      const query = (url.searchParams.get("query") ?? "").trim().toLowerCase();
      const found = users.filter(
        (user) => user.displayName.toLowerCase().includes(query) || user.emailAddress?.toLowerCase() === query,
      );
      return send(response, 200, found.map((user) => ({ ...user, active: true })));
    }

    if (api === "/search/jql" && method === "POST") {
      const { jql = "", fields } = (body ?? {}) as { jql?: string; fields?: string[] };
      return send(response, 200, { issues: search(jql).map((issue) => issueJson(issue, fields ?? ["summary", "status"])), isLast: true });
    }

    if (api === "/issue" && method === "POST") {
      const fields = ((body ?? {}) as { fields?: Record<string, unknown> }).fields ?? {};
      const project = (fields.project as { key?: string } | undefined)?.key ?? "ABC";
      const parent = (fields.parent as { key?: string } | undefined)?.key ?? null;
      if (parent && !issues.has(parent)) return notFound(response);
      nextNumber += 1;
      const key = `${project}-${nextNumber}`;
      store({ key, summary: String(fields.summary ?? ""), parent: parent ?? undefined, status: "To Do" });
      applyFields(issues.get(key)!, fields);
      return send(response, 201, { id: String(nextNumber), key, self: `${FAKE_JIRA_SITE_URL}/rest/api/3/issue/${nextNumber}` });
    }

    const transitionsMatch = api ? /^\/issue\/([^/]+)\/transitions$/.exec(api) : null;
    if (transitionsMatch) {
      const issue = issues.get(decodeURIComponent(transitionsMatch[1]));
      if (!issue) return notFound(response);
      if (method === "GET") {
        return send(response, 200, {
          transitions: FAKE_JIRA_STATUSES.map((status, index) => ({ id: String(index + 1), name: status, to: { name: status } })),
        });
      }
      const payload = (body ?? {}) as { transition?: { id?: string }; fields?: Record<string, unknown> };
      const target = FAKE_JIRA_STATUSES[Number(payload.transition?.id) - 1];
      if (!target) return send(response, 400, { errorMessages: ["Transition id is not valid for this issue."], errors: {} });
      const missing = (requiredFields[target.toLowerCase()] ?? []).filter(
        (fieldId) => isEmpty(payload.fields?.[fieldId]) && isEmpty(issue.fields[fieldId]),
      );
      if (missing.length > 0) {
        return send(response, 400, {
          errorMessages: [],
          errors: Object.fromEntries(missing.map((fieldId) => [fieldId, `${fieldId} is required.`])),
        });
      }
      applyFields(issue, payload.fields ?? {});
      issue.status = target;
      return send(response, 204);
    }

    const changelogMatch = api ? /^\/issue\/([^/]+)\/changelog$/.exec(api) : null;
    if (changelogMatch && method === "GET") {
      const issue = issues.get(decodeURIComponent(changelogMatch[1]));
      if (!issue) return notFound(response);
      const values = issue.history.map((change) => ({
        created: change.at,
        items: [{ field: "status", fromString: change.from, toString: change.to }],
      }));
      return send(response, 200, { values, total: values.length, isLast: true });
    }

    const issueMatch = api ? /^\/issue\/([^/]+)$/.exec(api) : null;
    if (issueMatch) {
      const issue = issues.get(decodeURIComponent(issueMatch[1]));
      if (!issue) return notFound(response);
      if (method === "GET") {
        const fieldsParam = url.searchParams.get("fields");
        return send(response, 200, issueJson(issue, fieldsParam ? fieldsParam.split(",").map((name) => name.trim()).filter(Boolean) : null));
      }
      if (method === "PUT") {
        applyFields(issue, ((body ?? {}) as { fields?: Record<string, unknown> }).fields ?? {});
        return send(response, 204);
      }
    }

    if (agile === "/board" && method === "GET") return send(response, 200, { values: [{ id: 1 }], isLast: true });
    const boardSprints = agile ? /^\/board\/1\/sprint$/.exec(agile) : null;
    if (boardSprints && method === "GET") {
      const state = url.searchParams.get("state") ?? "";
      return send(response, 200, { values: sprints().filter((sprint) => sprint.state === state), isLast: true });
    }

    const agileIssue = agile ? /^\/issue\/([^/]+)$/.exec(agile) : null;
    if (agileIssue && method === "GET") {
      const issue = issues.get(decodeURIComponent(agileIssue[1]));
      if (!issue) return notFound(response);
      return send(response, 200, { key: issue.key, fields: { sprint: issue.sprint ?? null, closedSprints: [] } });
    }

    return send(response, 404, { errorMessages: [`The fake Jira does not answer ${method} ${path}.`], errors: {} });
  };

  const server = createServer((request, response) => {
    handle(request, response).catch(() => send(response, 500, { errorMessages: ["Fake Jira error."], errors: {} }));
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
};

/** Test helper: reset the fake with this setup. */
export const resetFakeJira = async (baseUrl: string, setup: FakeJiraSetup): Promise<void> => {
  const response = await fetch(`${baseUrl}/__fake/reset`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(setup),
  });
  if (!response.ok) throw new Error(`Fake Jira reset failed: ${response.status}`);
};

/** Test helper: the fake's issues and request log. */
export const readFakeJira = async (baseUrl: string): Promise<FakeJiraState> =>
  (await (await fetch(`${baseUrl}/__fake/state`)).json()) as FakeJiraState;
