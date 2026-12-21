/**
 * Loaded into the end-to-end test server with `node --require`. Every outgoing HTTP(S) request to
 * another machine is refused, so Jira (or any other service) can never be called from a test run.
 * The database is reached over its own TCP protocol and is not affected. Refused hosts are appended
 * to the file named by E2E_BLOCKED_LOG so the runner can report them.
 *
 * The one exception (T-8): `fetch` calls to the made-up Jira site E2E_FAKE_JIRA_HOST are sent to the fake Jira at
 * E2E_FAKE_JIRA_URL, which must be a localhost address (e2e/support/fakeJira.ts). Nothing goes to a real Jira.
 */
/* eslint-disable @typescript-eslint/no-require-imports -- a CommonJS preload loaded with node --require */
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");

const LOG = process.env.E2E_BLOCKED_LOG;
const LOCAL = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

const hostOf = (target) => {
  try {
    if (typeof target === "string" || target instanceof URL) return new URL(target).hostname;
    if (target && typeof target === "object") {
      if (typeof target.url === "string") return new URL(target.url).hostname;
      return String(target.hostname || target.host || "").replace(/:\d+$/, "");
    }
  } catch {
    return "unparsable";
  }
  return "";
};

const refuse = (host) => {
  if (LOG) {
    try {
      fs.appendFileSync(LOG, `${host}\n`);
    } catch {
      // Logging is best effort; the request is refused either way.
    }
  }
  return new Error(`e2e: outgoing request to ${host} blocked`);
};

const isLocal = (host) => !host || LOCAL.has(host);

const FAKE_JIRA_HOST = process.env.E2E_FAKE_JIRA_HOST || "";
const FAKE_JIRA_URL = (() => {
  try {
    const url = new URL(process.env.E2E_FAKE_JIRA_URL || "");
    return LOCAL.has(url.hostname) ? url : null;
  } catch {
    return null;
  }
})();

/** The same path and query on the fake Jira. */
const toFakeJira = (input) => {
  const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const original = new URL(href);
  const target = new URL(`${original.pathname}${original.search}`, FAKE_JIRA_URL);
  return typeof input === "string" || input instanceof URL ? target.href : new Request(target, input);
};

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const host = hostOf(input);
  if (FAKE_JIRA_HOST && FAKE_JIRA_URL && host === FAKE_JIRA_HOST) return realFetch(toFakeJira(input), init);
  if (!isLocal(host)) throw refuse(host);
  return realFetch(input, init);
};

for (const mod of [http, https]) {
  for (const name of ["request", "get"]) {
    const original = mod[name];
    mod[name] = function blockedRequest(...args) {
      const host = hostOf(args[0]);
      if (!isLocal(host)) throw refuse(host);
      return original.apply(this, args);
    };
  }
}
