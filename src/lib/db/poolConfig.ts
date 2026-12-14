/**
 * Neon's pooled host (hostname contains "-pooler") is PgBouncer in transaction mode with
 * protocol-level prepared statements enabled, so prepared statements stay on there.
 * Prisma's old `pgbouncer=true` switch turned them off and made large inserts very slow
 * (measured on staging: 40 task rows took 8 s with it and 0.5 s without).
 * A small pool keeps a bulk Jira pull from opening one connection per story.
 *
 * Prisma 7 connects through the `pg` driver, which does not read Prisma's `pgbouncer` or
 * `connection_limit` URL options, so they are removed from the URL and the limit becomes `max`.
 *
 * `pg` already treats `sslmode=require` as `verify-full` (certificate checked) and warns that
 * this will change; it is written as `verify-full` so the check stays and the warning goes.
 */
export type PoolConfig = { connectionString: string; max?: number };

/** Pool size on the Neon pooler when the URL does not set connection_limit. */
export const DEFAULT_POOLER_CONNECTIONS = 5;

/**
 * @param raw - A database URL (DATABASE_URL or DIRECT_URL).
 * @returns The URL without Prisma-only options and the pool size, or undefined when raw is empty.
 */
export const poolConfigFromUrl = (raw: string | undefined): PoolConfig | undefined => {
  const trimmed = raw?.trim();
  if (!trimmed) return undefined;
  const [base, query = ""] = trimmed.split("?");
  const params = new URLSearchParams(query);
  const explicitLimit = Number(params.get("connection_limit"));
  params.delete("pgbouncer");
  params.delete("connection_limit");
  if (params.get("sslmode") === "require") params.set("sslmode", "verify-full");
  const rest = params.toString();
  const connectionString = rest ? `${base}?${rest}` : base;
  if (Number.isInteger(explicitLimit) && explicitLimit > 0) return { connectionString, max: explicitLimit };
  if (trimmed.includes("-pooler")) return { connectionString, max: DEFAULT_POOLER_CONNECTIONS };
  return { connectionString };
};
