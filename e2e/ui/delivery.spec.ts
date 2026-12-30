/**
 * Delivery report end to end (T-10) against the fake Jira: the south squad (Squad field set up) lists its tickets,
 * the detail batches read changelogs and sprints, and the page shows the rows with estimate and actual hours. Another
 * squad's ticket stays out. No real Jira is ever called.
 */
import { expect, test } from "@playwright/test";
import { getAs, state } from "../support/api";
import { collectPageErrors, expectShown, signIn, stayLocal } from "../support/browser";
import { FAKE_JIRA_FIELDS, FAKE_JIRA_SQUAD_OPTION, readFakeJira, resetFakeJira } from "../support/fakeJira";

const FAKE = state.fakeJira.baseUrl;
const SOUTH = state.squads.south;
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const dateOnly = (iso: string) => iso.slice(0, 10);
const SHIPPED = `E2E Delivery shipped ${state.run}`;
const WORKING = `E2E Delivery working ${state.run}`;
const OTHER = `E2E Delivery other squad ${state.run}`;
const ours = { [FAKE_JIRA_FIELDS.squad]: FAKE_JIRA_SQUAD_OPTION };
const sprint = { id: 900, name: "E2E Delivery sprint", state: "active" as const, startDate: daysAgo(10), endDate: daysAgo(-4) };

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await resetFakeJira(FAKE, {
    issues: [
      { key: "ABC-500", summary: "E2E Delivery epic", issueType: "Epic", status: "In Progress", fields: ours, created: daysAgo(20) },
      {
        key: "ABC-501",
        summary: SHIPPED,
        parent: "ABC-500",
        issueType: "Story",
        status: "Production",
        created: daysAgo(12),
        sprint,
        fields: {
          ...ours,
          [FAKE_JIRA_FIELDS.developmentEstimate]: 8,
          [FAKE_JIRA_FIELDS.testingEstimate]: 4,
          [FAKE_JIRA_FIELDS.developmentActual]: 10,
          [FAKE_JIRA_FIELDS.testingActual]: 3,
          [FAKE_JIRA_FIELDS.reviewTime]: 1,
        },
        history: [
          { at: daysAgo(6), from: "To Do", to: "In Progress" },
          { at: daysAgo(4), from: "In Progress", to: "Testing" },
          { at: daysAgo(2), from: "Testing", to: "Production" },
        ],
      },
      {
        key: "ABC-502",
        summary: WORKING,
        issueType: "Story",
        status: "In Progress",
        created: daysAgo(9),
        sprint,
        fields: { ...ours, [FAKE_JIRA_FIELDS.developmentEstimate]: 6 },
        history: [{ at: daysAgo(3), from: "To Do", to: "In Progress" }],
      },
      {
        key: "ABC-503",
        summary: OTHER,
        issueType: "Story",
        status: "Production",
        created: daysAgo(9),
        fields: { [FAKE_JIRA_FIELDS.squad]: { id: "29999", value: "Another squad" } },
        history: [{ at: daysAgo(2), from: "Testing", to: "Production" }],
      },
    ],
  });
});

test.beforeEach(async ({ context }) => {
  await stayLocal(context);
});

test("the report lists the squad's tickets and the details bring outcome and hours", async ({ request }) => {
  const from = dateOnly(daysAgo(30));
  const to = dateOnly(daysAgo(0));
  const listed = await getAs(request, "otherEm", `/api/tracker/delivery?preset=custom&phase=list&from=${from}&to=${to}`, SOUTH);
  expect(listed.status()).toBe(200);
  const report = await listed.json();
  const keys = [...report.records, ...(report.stillWorking ?? [])].map((record: { key: string }) => record.key);
  expect(keys).toEqual(expect.arrayContaining(["ABC-501", "ABC-502"]));
  expect(keys).not.toContain("ABC-503");
  expect(report.overlappingSprintIds).toContain(900);

  const params = new URLSearchParams({ phase: "details", from: report.from, to: report.to, keys: "ABC-501,ABC-502" });
  params.set("sprintIds", "900");
  const detailed = await getAs(request, "otherEm", `/api/tracker/delivery?${params.toString()}`, SOUTH);
  expect(detailed.status()).toBe(200);
  const { patches } = await detailed.json();
  const byKey = Object.fromEntries(patches.map((patch: { key: string }) => [patch.key, patch]));
  expect(byKey["ABC-501"]).toMatchObject({
    outcome: "shipped",
    workedInPeriod: true,
    releasedInPeriod: true,
    estimatedDevelopmentHours: 8,
    estimatedTestingHours: 4,
    actualDevelopmentHours: 10,
    actualTestingHours: 3,
    actualReviewHours: 1,
    sprintNames: ["E2E Delivery sprint"],
  });
  expect(byKey["ABC-502"]).toMatchObject({
    workedInPeriod: true,
    releasedInPeriod: false,
    inProgressAtPeriodEnd: true,
    estimatedDevelopmentHours: 6,
  });

  const fake = await readFakeJira(FAKE);
  const paths = fake.requests.map((row) => row.path);
  expect(paths.some((path) => path.startsWith("/rest/agile/1.0/board"))).toBe(true);
  expect(paths.some((path) => /\/issue\/ABC-501\/changelog/.test(path))).toBe(true);
  expect(fake.requests.every((row) => row.method !== "PUT" && !/transitions/.test(row.path))).toBe(true);
});

test("the EM sees the squad's tickets on the Delivery page with their hours", async ({ page, context }) => {
  const errors = collectPageErrors(page);
  await signIn(context, "otherEm");
  await page.goto("/delivery");
  // Last Month is chosen; the report loads when asked.
  await page.getByRole("button", { name: "Get report" }).click();
  await expectShown(page, SHIPPED);
  await expectShown(page, WORKING);
  const shippedRow = page.locator("tr", { hasText: SHIPPED });
  await expect(shippedRow).toContainText("ABC-501");
  // Estimate and actual hours arrive with the detail batches.
  await expect(shippedRow).toContainText("Dev 8", { timeout: 30_000 });
  await expect(shippedRow).toContainText("Test 4");
  await expect(shippedRow).toContainText("Dev 10");
  await expect(shippedRow).toContainText("Total 14");
  expect(await page.evaluate((text) => document.body.innerText.includes(text), OTHER)).toBe(false);
  expect(errors).toEqual([]);
});
