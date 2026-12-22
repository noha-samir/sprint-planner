/** J-1: read and save the shared Jira hours rules (one JSON column on the shared BoardSettings row, id 1). */
import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { PublicError } from "@/lib/http/publicError";
import { jiraHoursRulesErrors, normalizeJiraHoursRules, type JiraHoursRules } from "./jiraHoursRules";

const SETTINGS_ID = 1;

/** The saved rules; empty (no checks) when nothing is saved. */
export const readJiraHoursRules = async (): Promise<JiraHoursRules> => {
  const row = await prisma.boardSettings.findUnique({ where: { id: SETTINGS_ID }, select: { jiraHoursRules: true } });
  return normalizeJiraHoursRules(row?.jiraHoursRules ?? null);
};

/**
 * Save the rules (super admin; the route checks the role).
 * @throws PublicError 400 with the problems when the rules are not valid.
 */
export const writeJiraHoursRules = async (value: unknown): Promise<JiraHoursRules> => {
  const rules = normalizeJiraHoursRules(value);
  const errors = jiraHoursRulesErrors(rules);
  if (errors.length > 0) throw new PublicError(errors.join(" "), 400);
  const json = rules as unknown as Prisma.InputJsonValue;
  await prisma.boardSettings.upsert({
    where: { id: SETTINGS_ID },
    create: { id: SETTINGS_ID, jiraHoursRules: json },
    update: { jiraHoursRules: json },
  });
  return rules;
};
