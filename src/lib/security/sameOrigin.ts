/**
 * CSRF defence in depth for API writes: a browser request that changes data must come from this site.
 * Session cookies are already SameSite=Lax; this also blocks cross-site writes from older browsers
 * and sibling subdomains. Requests without browser headers (scripts, health checks) are allowed.
 */

const UNSAFE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Whether a request should be rejected as cross-site.
 * @param method - HTTP method.
 * @param host - The host the request was sent to (e.g. `planner.example.com`).
 * @param origin - The `Origin` header, if any.
 * @param fetchSite - The `Sec-Fetch-Site` header, if any.
 * @returns true when the write comes from another site.
 */
export const isCrossSiteWrite = (
  method: string,
  host: string,
  origin: string | null,
  fetchSite: string | null,
): boolean => {
  if (!UNSAFE_METHODS.has(method.toUpperCase())) return false;
  if (fetchSite === "cross-site" || fetchSite === "same-site") return true;
  if (!origin) return false;
  if (origin === "null") return true;
  try {
    return new URL(origin).host.toLowerCase() !== host.toLowerCase();
  } catch {
    return true;
  }
};
