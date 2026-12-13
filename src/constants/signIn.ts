import { publicAuthEnv } from "@/lib/config/publicEnv";

/** Shown on the sign-in page (client-safe). */
export const SIGN_IN_EMAIL_DOMAIN = publicAuthEnv.allowedEmailDomain;

/** Atlassian page where users create a personal Jira API token. */
export const JIRA_API_TOKEN_CREATE_URL =
  "https://id.atlassian.com/manage-profile/security/api-tokens";

const EMAIL_DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

/**
 * @param value - Domain typed in User Management, with or without a leading @.
 * @returns Lowercase domain, or null when it is not a domain name.
 */
export const normalizeEmailDomain = (value: string): string | null => {
  const domain = value.trim().toLowerCase().replace(/^@/, "");
  if (!domain || domain.length > 253 || !EMAIL_DOMAIN.test(domain)) return null;
  return domain;
};

/** True when the email has one name part and its domain is the allowed sign-in domain. */
export function isSignInAllowedEmail(
  emailLowerTrimmed: string,
  domain: string = SIGN_IN_EMAIL_DOMAIN,
): boolean {
  const allowed = domain.trim().toLowerCase() || SIGN_IN_EMAIL_DOMAIN;
  const parts = emailLowerTrimmed.split("@");
  return parts.length === 2 && parts[0].length > 0 && parts[1] === allowed;
}
