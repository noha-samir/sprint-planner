/**
 * Neon’s pooled host (hostname contains "-pooler") is PgBouncer in transaction mode.
 * Prisma must disable prepared statements there, and a small pool keeps a bulk Jira pull
 * from opening one connection per story.
 * @param raw - DATABASE_URL. Direct (non-pooler) URLs are returned unchanged.
 * @returns The same URL, plus pgbouncer=true and connection_limit=5 when it is a pooler URL and those are missing.
 */
export const pooledDatabaseUrl = (raw: string | undefined): string | undefined => {
  if (!raw || !raw.includes("-pooler")) return raw;
  const [base, query = ""] = raw.split("?");
  const params = new URLSearchParams(query);
  if (!params.has("pgbouncer")) params.set("pgbouncer", "true");
  if (!params.has("connection_limit")) params.set("connection_limit", "5");
  return `${base}?${params.toString()}`;
};
