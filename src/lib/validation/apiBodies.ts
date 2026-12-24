/**
 * Zod schemas and parsers for API request bodies. Each parser throws when the body is invalid.
 */
import { z } from "zod";
import { JIRA_COMMENT_MAX_CHARS, JIRA_COMMENT_MAX_MENTIONS } from "@/lib/tracker/shared";

const maxTasks = 500;
const maxResources = 200;

const taskSchema = z
  .object({
    id: z.string().trim().min(1).max(128),
    storyName: z.string().max(500).optional(),
    storyLink: z.string().max(2000).optional(),
    status: z.string().max(80).optional(),
  })
  .passthrough();

const resourceSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    type: z.string().max(40).optional(),
  })
  .passthrough();

export const plannerStateWriteSchema = z.object({
  tasks: z.array(taskSchema).max(maxTasks).optional(),
  resources: z.array(resourceSchema).max(maxResources).optional(),
  config: z.record(z.string(), z.unknown()).nullable().optional(),
  plannerMeta: z.record(z.string(), z.unknown()).nullable().optional(),
  timelineStartDate: z.string().max(40).nullable().optional(),
  baseUpdatedAt: z.string().max(64).nullable().optional(),
  updatedAt: z.string().max(64).optional(),
});

export type PlannerStateWriteInput = z.infer<typeof plannerStateWriteSchema>;

/** Validates a planner state save body. */
export const parsePlannerStateWriteBody = (body: unknown): PlannerStateWriteInput =>
  plannerStateWriteSchema.parse(body);

/** An archived sprint needs its start date (History is keyed by it); other config fields pass through. */
export const historyWriteSchema = z.object({
  tasks: z.array(taskSchema).max(maxTasks).optional(),
  resources: z.array(resourceSchema).max(maxResources).optional(),
  config: z.object({ sprintStartDate: z.string().trim().min(1).max(40) }).passthrough(),
});

/** Validates a history snapshot save body. */
export const parseHistoryWriteBody = (body: unknown) => historyWriteSchema.parse(body);

const parentFieldsSchema = z
  .object({
    developmentEstimateHours: z.string().max(80).optional(),
    testingEstimateHours: z.string().max(80).optional(),
    developmentActualHours: z.string().max(80).optional(),
    testingActualHours: z.string().max(80).optional(),
    reviewTimeHours: z.string().max(80).optional(),
    qcEngineer: z.string().max(80).optional(),
    productManager: z.string().max(80).optional(),
    branchName: z.string().max(80).optional(),
  })
  .partial();

export const squadJiraConfigWriteSchema = z
  .object({
    siteUrl: z.string().max(300).optional(),
    projectKey: z.string().max(32).optional(),
    issueTypeSubTask: z.string().max(80).optional(),
    parentStoryFields: parentFieldsSchema.optional(),
    qcEngineerFieldIsUser: z.boolean().optional(),
    productManagerFieldIsUser: z.boolean().optional(),
    subtaskSquadFieldId: z.string().max(80).optional(),
    subtaskSquadOptionId: z.string().max(80).optional(),
    excludedDeliveryIssueTypes: z.array(z.string().trim().max(80)).max(40).optional(),
  })
  .passthrough();

/** Validates a squad Jira settings save body. */
export const parseSquadJiraConfigWriteBody = (body: unknown) =>
  squadJiraConfigWriteSchema.parse(body);

export const jiraSingleTaskSchema = z.object({
  task: taskSchema,
  plannerPeople: z
    .array(
      z.object({
        name: z.string(),
        nickname: z.string().nullable().optional(),
        type: z.string().max(40).nullable().optional(),
      }),
    )
    .max(200)
    .optional(),
  plannerNames: z.array(z.string()).max(200).optional(),
});

/** Validates a single-task Jira request body (task plus optional planner people and names). */
export const parseJiraSingleTaskBody = (body: unknown) => jiraSingleTaskSchema.parse(body);

const jiraHoursCheckSchema = z.object({ tasks: z.array(taskSchema).min(1).max(100) });

/** Validates a Push hours check body (J-1): the stories about to be pushed. */
export const parseJiraHoursCheckBody = (body: unknown) => jiraHoursCheckSchema.parse(body);

export const jiraRemoteChangesSchema = z.object({
  tasks: z
    .array(
      z.object({
        taskId: z.string().trim().min(1).max(128),
        storyLink: z.string().max(2000),
        lastPulledAt: z.string().max(64).nullable().optional(),
        lastPushedAt: z.string().max(64).nullable().optional(),
      }),
    )
    .min(1)
    .max(maxTasks),
});

/** Validates a Jira remote-changes check body (1 or more tasks with their last pull/push times). */
export const parseJiraRemoteChangesBody = (body: unknown) => jiraRemoteChangesSchema.parse(body);

export const jiraCommentWriteSchema = z.object({
  text: z.string().trim().min(1).max(JIRA_COMMENT_MAX_CHARS),
  mentions: z
    .array(
      z.object({
        accountId: z.string().trim().min(1).max(128),
        displayName: z.string().trim().min(1).max(200),
      }),
    )
    .max(JIRA_COMMENT_MAX_MENTIONS)
    .default([]),
});

/** Jira comment ids are numeric strings. */
export const jiraCommentIdSchema = z.string().regex(/^\d{1,20}$/);
