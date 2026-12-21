/**
 * End-to-end runner: `npm run e2e` (Playwright API + browser tests) or `npm run e2e:load` (load test).
 *
 * 1. Checks that the database is the allowed test (staging) database; otherwise nothing runs.
 * 2. Removes leftovers of an earlier run, saves the shared settings, and creates the run's
 *    `e2e-` squads and users.
 * 3. Starts the production build (`next start`) with a one-run session secret and with every
 *    outgoing request blocked (e2e/support/blockNetwork.cjs), so Jira is never called. The e2e squad's
 *    Jira is a local fake (e2e/support/fakeJira.ts) on E2E_FAKE_JIRA_PORT (default: the server port + 1).
 * 4. Runs the tests, then always stops the server, writes the settings back and removes the
 *    run's rows.
 *
 * Flags: --build (build first), --load (load test instead of Playwright); other arguments go to Playwright.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { encode } from "next-auth/jwt";
import { assertTestDatabase } from "./support/env";
import { FAKE_JIRA_SITE_HOST, startFakeJira } from "./support/fakeJira";
import { createTestData, removeTestData, restoreSettings, snapshotSettings } from "./support/fixtures";
import { STATE_FILE, type E2ERole, type E2EState } from "./support/state";
import { createPrismaClient } from "../src/lib/db/createPrismaClient";

const PORT = Number(process.env.E2E_PORT ?? 3210);
const BASE_URL = `http://localhost:${PORT}`;
const FAKE_JIRA_PORT = Number(process.env.E2E_FAKE_JIRA_PORT ?? PORT + 1);
const FAKE_JIRA_URL = `http://127.0.0.1:${FAKE_JIRA_PORT}`;
// Production builds use the secure cookie name (src/auth.ts); browsers accept it on localhost.
const COOKIE_NAME = "__Secure-authjs.session-token";
const BLOCKED_LOG = path.resolve("e2e/.blocked-hosts.log");

const args = process.argv.slice(2);
const wantsBuild = args.includes("--build");
const loadMode = args.includes("--load");
const passThrough = args.filter((arg) => arg !== "--build" && arg !== "--load");

const run = randomBytes(3).toString("hex");
const sessionSecret = randomBytes(32).toString("base64url");

type Claims = { role: string; globalAdmin: boolean; allowedSquads: string[]; squadRoles: Record<string, string> };

/**
 * A session cookie shaped like one Auth.js issues at sign-in (src/auth.ts jwt callback), signed with
 * this run's secret. Each request still checks the session version against the database, and the
 * permissions are reloaded from the database after 5 minutes, as for a real session.
 */
const mintCookie = async (email: string, squadId: string, claims: Claims): Promise<string> => {
  const now = Date.now();
  const token = await encode({
    salt: COOKIE_NAME,
    secret: sessionSecret,
    maxAge: 2 * 60 * 60,
    token: { email, sub: email, name: email, squadId, ...claims, sessionVersion: 0, entitlementsRefreshedAt: now, sessionVerifiedAt: now },
  });
  return `${COOKIE_NAME}=${token}`;
};

const waitForServer = async (server: ChildProcess): Promise<void> => {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Error("The test server stopped while starting.");
    try {
      const response = await fetch(`${BASE_URL}/sign-in`);
      if (response.ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("The test server did not start within 90 seconds.");
};

const runChild = (command: string, commandArgs: string[], env: NodeJS.ProcessEnv): Promise<number> =>
  new Promise((resolve) => {
    const child = spawn(command, commandArgs, { stdio: "inherit", env });
    child.on("exit", (code) => resolve(code ?? 1));
  });

async function main(): Promise<number> {
  assertTestDatabase();
  if (wantsBuild || !existsSync(".next/BUILD_ID")) {
    const build = spawnSync("npm", ["run", "build"], { stdio: "inherit", shell: true });
    if (build.status !== 0) return build.status ?? 1;
  }

  const prisma = createPrismaClient(process.env.DATABASE_URL);
  await removeTestData(prisma);
  const settings = await snapshotSettings(prisma);
  let server: ChildProcess | null = null;
  let fakeJira: Awaited<ReturnType<typeof startFakeJira>> | null = null;
  try {
    // The test server decrypts Jira tokens with JIRA_TOKEN_ENCRYPTION_KEY, else its AUTH_SECRET (secretBox.ts).
    const jiraTokenSecret = process.env.JIRA_TOKEN_ENCRYPTION_KEY?.trim() || sessionSecret;
    const { squads, emails, developer, jira } = await createTestData(prisma, run, jiraTokenSecret);
    fakeJira = await startFakeJira(FAKE_JIRA_PORT);
    const squadOf: Record<E2ERole, string> = {
      admin: squads.north,
      em: squads.north,
      editor: squads.north,
      reviewer: squads.north,
      otherEm: squads.south,
      revoked: squads.north,
    };
    const visibleSquads = (await prisma.squad.findMany({ where: { hidden: false }, select: { id: true } })).map((squad) => squad.id);
    const member = (squadId: string, role: string): Claims => ({ role, globalAdmin: false, allowedSquads: [squadId], squadRoles: { [squadId]: role } });
    const claimsOf: Record<E2ERole, Claims> = {
      admin: { role: "super_admin", globalAdmin: true, allowedSquads: visibleSquads, squadRoles: {} },
      em: member(squads.north, "em"),
      editor: member(squads.north, "editor"),
      reviewer: member(squads.north, "reviewer"),
      otherEm: member(squads.south, "em"),
      revoked: member(squads.north, "editor"),
    };
    const cookies = {} as Record<E2ERole, string>;
    for (const role of Object.keys(emails) as E2ERole[]) {
      cookies[role] = await mintCookie(emails[role], squadOf[role], claimsOf[role]);
    }
    const state: E2EState = {
      run,
      baseUrl: BASE_URL,
      squads,
      emails,
      developer,
      cookies,
      statusName: `E2E Review ${run}`,
      fakeJira: { baseUrl: FAKE_JIRA_URL, emAccountId: jira.emAccountId },
    };
    writeFileSync(STATE_FILE, JSON.stringify(state));
    rmSync(BLOCKED_LOG, { force: true });

    server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(PORT)], {
      stdio: ["ignore", "ignore", "inherit"],
      env: {
        ...process.env,
        NODE_ENV: "production",
        AUTH_SECRET: sessionSecret,
        AUTH_URL: BASE_URL,
        E2E_BLOCKED_LOG: BLOCKED_LOG,
        E2E_FAKE_JIRA_HOST: FAKE_JIRA_SITE_HOST,
        E2E_FAKE_JIRA_URL: FAKE_JIRA_URL,
        NODE_OPTIONS: "--require ./e2e/support/blockNetwork.cjs",
      },
    });
    await waitForServer(server);

    const childEnv = { ...process.env, E2E_STATE: STATE_FILE };
    return loadMode
      ? await runChild(process.execPath, ["node_modules/tsx/dist/cli.mjs", "e2e/load/loadTest.ts", ...passThrough], childEnv)
      : await runChild(process.execPath, ["node_modules/@playwright/test/cli.js", "test", ...passThrough], childEnv);
  } finally {
    server?.kill();
    fakeJira?.close();
    await restoreSettings(prisma, settings);
    await removeTestData(prisma);
    await prisma.$disconnect();
    rmSync(STATE_FILE, { force: true });
    if (existsSync(BLOCKED_LOG)) {
      const hosts = [...new Set(readFileSync(BLOCKED_LOG, "utf8").split("\n").filter(Boolean))];
      console.log(`Outgoing requests blocked during the run: ${hosts.length ? hosts.join(", ") : "none"}`);
      rmSync(BLOCKED_LOG, { force: true });
    } else {
      console.log("Outgoing requests blocked during the run: none");
    }
    console.log("Test squads, users and settings changes were removed.");
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
