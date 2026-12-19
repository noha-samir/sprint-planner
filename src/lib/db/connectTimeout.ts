/**
 * How long Node waits on each address of the database host before trying the next one.
 * Node tries a host's addresses in turn and gives each only 250 ms by default. On a slow connection (more than 250 ms
 * to reach the database) every attempt is cut short and the query fails with ETIMEDOUT even though the database is
 * fine; addresses this network cannot use at all (for example IPv6 without IPv6) still fail at once.
 * Measured locally on a slow link: 3 of 6 connections at 250 ms, 6 of 6 at 2.5 s. Fast links (the app and the database
 * in the same region) connect in milliseconds and are not affected.
 */
import net from "node:net";

/** Time given to each address of the database host. */
export const DB_CONNECT_ATTEMPT_MS = 2500;

/**
 * Raise Node's per-address connect time to at least `minimumMs` (never lowers a larger value set elsewhere).
 * @returns The value in effect afterwards.
 */
export const ensureConnectAttemptTimeout = (minimumMs: number = DB_CONNECT_ATTEMPT_MS): number => {
  if (typeof net.getDefaultAutoSelectFamilyAttemptTimeout !== "function") return 0;
  if (net.getDefaultAutoSelectFamilyAttemptTimeout() < minimumMs) net.setDefaultAutoSelectFamilyAttemptTimeout(minimumMs);
  return net.getDefaultAutoSelectFamilyAttemptTimeout();
};
