/**
 * Neon's pooled host (hostname contains "-pooler") is PgBouncer in transaction mode with
 * protocol-level prepared statements enabled, so Prisma can keep using prepared statements there.
 * Prisma's `pgbouncer=true` switch turns them off and makes large inserts very slow
 * (measured on staging: 40 task rows took 8 s with it and 0.5 s without), so it is removed.
 * A small pool keeps a bulk Jira pull from opening one connection per story.
 * @param raw - DATABASE_URL. Direct (non-pooler) URLs are returned unchanged.
 * @returns The same URL without pgbouncer=true, plus connection_limit=5 when it is a pooler URL and that is missing.
 */
export const pooledDatabaseUrl = (raw: string | undefined): string | undefined => {
  if (!raw || !raw.includes("-pooler")) return raw;
  const [base, query = ""] = raw.split("?");
  const params = new URLSearchParams(query);
  params.delete("pgbouncer");
  if (!params.has("connection_limit")) params.set("connection_limit", "5");
  return `${base}?${params.toString()}`;
};
