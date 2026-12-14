/**
 * Loaded into the end-to-end test server with `node --require`. Every outgoing HTTP(S) request to
 * another machine is refused, so Jira (or any other service) can never be called from a test run.
 * The database is reached over its own TCP protocol and is not affected. Refused hosts are appended
 * to the file named by E2E_BLOCKED_LOG so the runner can report them.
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

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const host = hostOf(input);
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
