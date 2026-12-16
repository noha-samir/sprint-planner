/**
 * Zod schemas that validate the access registry (squads, users, squad accounts)
 * and User Management write requests.
 */
import { z } from "zod";
import { personTitleOrNull } from "./personTitle";
import { isSquadIconChoice } from "@/lib/ui/squadIcon";

const userRoleSchema = z.enum(["super_admin", "em", "editor", "reviewer"]);
const personTitleSchema = z.string().transform((value, ctx) => {
  const title = personTitleOrNull(value);
  if (!title) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Choose a title." });
    return z.NEVER;
  }
  return title;
});

const squadIdSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_-]{1,64}$/, "Invalid squad id");

const emailSchema = z.string().trim().toLowerCase().email().max(320);

const squadSchema = z.object({
  id: squadIdSchema,
  name: z.string().trim().min(1).max(120),
  emEmail: z.union([emailSchema, z.literal("")]),
  pmEmails: z.array(emailSchema).max(20).default([]),
  hidden: z.boolean().optional(),
  icon: z
    .union([z.string().refine(isSquadIconChoice, "Pick one of the squad icons"), z.null()])
    .optional(),
});

const userAccountSchema = z.object({
  email: emailSchema,
  role: userRoleSchema,
  squadId: z.union([squadIdSchema, z.null()]),
  title: z.union([personTitleSchema, z.null()]).optional(),
  jiraDisplayName: z.union([z.string().trim().min(1).max(200), z.null()]).optional(),
  plannerAccess: z.boolean().optional(),
  deletedAt: z.union([z.string().trim().min(1).max(40), z.null()]).optional(),
  noHome: z.boolean().optional(),
});

export const accessRegistrySchema = z.object({
  squads: z.array(squadSchema).min(1).max(100),
  users: z.array(userAccountSchema).max(2000),
  squadAccounts: z.array(userAccountSchema).max(2000),
});

/**
 * User Management PUT: access registry (squad PM emails + users; PM roster people still live on Resources),
 * plus the registry version the page loaded (`baseVersion`, optional) for the conflict check.
 */
export const userManagementWriteSchema = accessRegistrySchema.extend({
  baseVersion: z.string().trim().max(128).optional(),
});

export type UserManagementWriteInput = z.infer<typeof userManagementWriteSchema>;

/** Validate User Management PUT body (squads + users + squadAccounts). */
export const parseUserManagementWriteBody = (body: unknown): UserManagementWriteInput =>
  userManagementWriteSchema.parse(body);
