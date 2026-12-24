import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    squadJiraConfig: {
      findUnique: vi.fn().mockResolvedValue({
        squadId: "north",
        siteUrl: "https://example.atlassian.net",
        projectKey: "DEMO",
        issueTypeSubTask: "Sub-task",
        productManagerName: "Alex Rivera",
        productManagerJiraAccountId: "acct-pm-1",
        developmentEstimateFieldId: "customfield_10001",
        testingEstimateFieldId: null,
        developmentActualFieldId: "customfield_20001",
        testingActualFieldId: null,
        reviewTimeFieldId: "customfield_20003",
        qcEngineerFieldId: null,
        productManagerFieldId: null,
        branchNameFieldId: null,
        qcEngineerFieldIsUser: true,
        productManagerFieldIsUser: true,
        subtaskSquadFieldId: null,
        subtaskSquadOptionId: "10001",
        engineeringManagerFieldId: null,
        assigneesSyncedAt: null,
        assignees: [
          { resourceName: "Morgan", jiraAccountId: "acct-dev-1" },
          { resourceName: "Casey", jiraAccountId: "acct-dev-2" },
        ],
      }),
      findFirst: vi.fn(),
    },
    squad: {
      findUnique: vi.fn().mockResolvedValue({ id: "north" }),
    },
  },
}));

import { prisma } from "@/lib/db/prisma";
import { readSquadJiraConfig, resolveJiraSiteUrl } from "./configStore";

describe("readSquadJiraConfig north", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reads product settings from DB only (no env merge)", async () => {
    const config = await readSquadJiraConfig("north");
    expect(config.siteUrl).toBe("https://example.atlassian.net");
    expect(config.subtaskSquadOptionId).toBe("10001");
    expect(config.projectKey).toBe("DEMO");
    expect(config.parentStoryFields.developmentEstimateHours).toBe("customfield_10001");
    expect(config.parentStoryFields).toMatchObject({
      developmentActualHours: "customfield_20001",
      testingActualHours: "",
      reviewTimeHours: "customfield_20003",
    });
    expect(config.assigneeMap.Casey).toBe("acct-dev-2");
    expect(config.assigneeMap.Morgan).toBe("acct-dev-1");
    expect(config.productManagerName).toBe("Alex Rivera");
    expect(config.productManagerJiraAccountId).toBe("acct-pm-1");
  });
});

describe("resolveJiraSiteUrl", () => {
  it("returns the preferred squad site URL", async () => {
    const url = await resolveJiraSiteUrl("north");
    expect(url).toBe("https://example.atlassian.net");
  });

  it("never falls back to an end-to-end test squad's (fake) site", async () => {
    vi.mocked(prisma.squadJiraConfig.findUnique).mockResolvedValueOnce(null as never);
    vi.mocked(prisma.squadJiraConfig.findFirst).mockResolvedValueOnce({ siteUrl: "https://example.atlassian.net" } as never);
    await expect(resolveJiraSiteUrl("squad-without-config")).resolves.toBe("https://example.atlassian.net");
    expect(vi.mocked(prisma.squadJiraConfig.findFirst).mock.calls[0]?.[0]?.where).toMatchObject({
      squadId: { not: { startsWith: "e2e-" } },
    });
  });
});
