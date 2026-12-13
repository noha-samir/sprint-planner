import { logHandledError } from "@/lib/logging/logger";
import { prisma } from "@/lib/db/prisma";
import { normalizeEmailDomain } from "@/constants/signIn";

const DEFAULT_DOMAIN = "example.com";

const trim = (value: string | undefined): string => value?.trim() ?? "";

let cachedDomain: string | null = null;
let cacheLoaded = false;

const domainFromEnv = (): string | null => {
  const fromEnv =
    trim(process.env.AUTH_ALLOWED_EMAIL_DOMAIN) || trim(process.env.NEXT_PUBLIC_AUTH_ALLOWED_EMAIL_DOMAIN);
  return fromEnv ? fromEnv.toLowerCase() : null;
};

/** Refresh in-memory AppConfig cache from Postgres (safe to call from async routes). */
export const refreshAppConfigCache = async (): Promise<void> => {
  try {
    const row = await prisma.appConfig.findUnique({ where: { id: 1 } });
    cachedDomain = row?.allowedEmailDomain?.trim().toLowerCase() || null;
  } catch (error) {
    logHandledError("app_config_read_failed", error);
    cachedDomain = null;
  } finally {
    cacheLoaded = true;
  }
};

/**
 * Allowed sign-in email domain.
 * Priority: AUTH_ALLOWED_EMAIL_DOMAIN / NEXT_PUBLIC_* → AppConfig DB row → default (dev only).
 * In production, env or DB must provide a domain (no silent default).
 */
/**
 * Effective sign-in domain and the value stored in AppConfig.
 * The environment variable wins over the stored row when it is set.
 */
export const readEmailDomainSettings = async (): Promise<{
  allowedEmailDomain: string;
  storedEmailDomain: string;
  lockedByEnv: boolean;
}> => {
  const fromEnv = domainFromEnv();
  let stored = "";
  try {
    const row = await prisma.appConfig.findUnique({
      where: { id: 1 },
      select: { allowedEmailDomain: true },
    });
    stored = row?.allowedEmailDomain?.trim().toLowerCase() || "";
  } catch (error) {
    logHandledError("app_config_read_failed", error);
    stored = "";
  }
  return {
    allowedEmailDomain: fromEnv || stored || DEFAULT_DOMAIN,
    storedEmailDomain: stored,
    lockedByEnv: Boolean(fromEnv),
  };
};

/**
 * Save the sign-in domain typed in User Management.
 * @param value - Domain name.
 * @returns The stored domain, or null when the value is not a domain.
 */
export const writeAllowedEmailDomain = async (value: string): Promise<string | null> => {
  const domain = normalizeEmailDomain(value);
  if (!domain) return null;
  await prisma.appConfig.upsert({
    where: { id: 1 },
    create: { id: 1, allowedEmailDomain: domain },
    update: { allowedEmailDomain: domain },
  });
  await refreshAppConfigCache();
  return domain;
};

/**
 * Get the sign-in email domain: the env value first, then the saved value.
 * Falls back to the default domain outside production; throws in production when none is set.
 */
export const getAllowedEmailDomain = async (): Promise<string> => {
  const fromEnv = domainFromEnv();
  if (fromEnv) {
    return fromEnv;
  }
  if (!cacheLoaded) {
    await refreshAppConfigCache();
  }
  if (cachedDomain) {
    return cachedDomain;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "AUTH_ALLOWED_EMAIL_DOMAIN (or AppConfig.allowedEmailDomain) is required in production",
    );
  }
  return DEFAULT_DOMAIN;
};
