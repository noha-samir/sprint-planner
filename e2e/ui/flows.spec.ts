/**
 * Browser flows against the production build and the real database (UI → logic → database).
 * Stories are saved through the API first, then the pages are driven like a user would.
 */
import { expect, test } from "@playwright/test";
import { getAs, sendAs, state, story } from "../support/api";
import { collectPageErrors, expectShown, signIn, stayLocal } from "../support/browser";

const STORY_ONE = `E2E UI story ${state.run}`;
const STORY_TWO = `E2E UI second ${state.run}`;

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ request }) => {
  const board = await (await getAs(request, "editor", "/api/board")).json();
  const saved = await sendAs(request, "post", "editor", "/api/board", {
    tasks: [story(`e2e-${state.run}-ui-1`, STORY_ONE), story(`e2e-${state.run}-ui-2`, STORY_TWO, "In Progress")],
    baseUpdatedAt: board.updatedAt ?? null,
  });
  expect(saved.status()).toBe(200);
});

test.beforeEach(async ({ context }) => {
  await stayLocal(context);
});

test("signed out, the dashboard sends you to sign in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in/);
  await expect(page.locator('input[type="email"]')).toBeVisible();
});

test("an editor sees the squad's stories on the dashboard", async ({ page, context }) => {
  const errors = collectPageErrors(page);
  await signIn(context, "editor");
  await page.goto("/");
  await expectShown(page, STORY_ONE);
  await expectShown(page, STORY_TWO);
  expect(errors).toEqual([]);
});

test("an editor's change in the table is saved to the database", async ({ page, context, request }) => {
  await signIn(context, "editor");
  await page.goto("/");
  await expectShown(page, STORY_ONE);
  const renamed = `${STORY_ONE} edited`;
  await page.getByRole("button", { name: `Edit name and link for ${STORY_ONE}` }).click();
  const form = page.getByRole("form", { name: "Story name and link" });
  await form.getByPlaceholder("Story Name").fill(renamed);
  await form.getByPlaceholder("Story Name").press("Enter");
  await expect
    .poll(
      async () => {
        const board = await (await getAs(request, "editor", "/api/board")).json();
        return (board.tasks as Array<{ storyName: string }>).some((task) => task.storyName === renamed);
      },
      { timeout: 30_000, message: "the edited name in the database" },
    )
    .toBe(true);
});

test("a reviewer sees the board but cannot add stories", async ({ page, context }) => {
  await signIn(context, "reviewer");
  await page.goto("/");
  await expectShown(page, STORY_TWO);
  await expect(page.getByTitle("Add one task or paste several")).toHaveCount(0);
});

test("a person from another squad does not see this squad's stories", async ({ page, context }) => {
  await signIn(context, "otherEm");
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  expect(await page.evaluate((text) => document.body.innerText.includes(text), STORY_TWO)).toBe(false);
});

test("the super admin sees the shared settings under Squad → Sprint settings, each section hidden until shown", async ({ page, context }) => {
  await signIn(context, "admin");
  await page.goto("/squad?tab=sprint");
  const reserved = page.getByRole("region", { name: "Reserved activities", exact: true });
  await expect(reserved.getByRole("heading", { name: "Reserved activities" })).toBeVisible({ timeout: 30_000 });
  await expect(reserved.getByText("You can edit")).toBeVisible();
  await expect(page.getByLabel("Name of Daily standup")).toBeHidden();
  await reserved.getByRole("button", { name: "Show Reserved activities" }).click();
  await expect(page.getByLabel("Name of Daily standup")).toHaveValue("Daily standup");
  await expect(page.getByRole("button", { name: "Save reserved activities" })).toBeDisabled();

  await page.getByRole("button", { name: "Show all" }).click();
  await expect(page.getByRole("group", { name: "Weekend days" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Mobile apps" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Story statuses" })).toBeVisible();
  await expect(page.getByLabel("Release ordering (stories without PO priority)")).toBeEnabled();
  await expect(page.getByRole("button", { name: "Save dates" })).toBeDisabled();
  const tracks = page.getByRole("group", { name: "Daily standup applies to", exact: true });
  await expect(tracks.getByRole("button", { name: "BE", exact: true })).toBeVisible();
  await expect(page.getByText("Development hours per day")).toHaveCount(0);
  await page.getByRole("button", { name: "Hide all" }).click();
  await expect(page.getByLabel("Name of Daily standup")).toBeHidden();
});

test("an EM sees every Sprint settings section read-only, release ordering included", async ({ page, context }) => {
  await signIn(context, "em");
  await page.goto("/squad?tab=sprint");
  await expect(page.getByRole("heading", { name: "This squad's sprint" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("You can edit")).toHaveCount(1); // only the legend at the top
  await page.getByRole("button", { name: "Show all" }).click();
  await expect(page.getByLabel("Release ordering (stories without PO priority)")).toBeDisabled();
  await expect(
    page.getByText("Only a super admin can change this sprint's dates and release ordering.", { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Save dates" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save reserved activities" })).toHaveCount(0);
});

test("an EM opens Capacity from the menu and sees the sprint and the squad totals", async ({ page, context }) => {
  const errors = collectPageErrors(page);
  await signIn(context, "em");
  await page.goto("/");
  await page.getByRole("link", { name: /Capacity/ }).first().click();
  await expect(page).toHaveURL(/\/capacity/);
  await expect(page.getByRole("heading", { name: "Capacity" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/working days × \d+ h/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Refresh from Jira|Reading Jira/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Home people" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("a person is counted on Capacity and My People once the EM sets their level", async ({ page, context, request }) => {
  const errors = collectPageErrors(page);
  const { developer } = state;
  await signIn(context, "em");
  await page.goto("/capacity");
  const row = page.getByRole("row").filter({ hasText: developer.name });
  await expect(row.getByText("Needs a level")).toBeVisible({ timeout: 30_000 });

  const saved = await sendAs(request, "put", "em", "/api/access/level", { email: developer.email, level: "junior" });
  expect(saved.status()).toBe(200);
  await page.reload();
  await expect(row.getByText("Junior")).toBeVisible({ timeout: 30_000 });
  await expect(row.getByText("Needs a level")).toHaveCount(0);
  await expect(row.getByRole("img", { name: /Reserved \d/ })).toBeVisible();

  await page.goto("/squad?tab=people");
  const card = page.locator("#my-people-Backend").getByRole("button", { name: new RegExp(developer.name) }).first();
  await expect(page.locator("#my-people-Backend").getByText(/h left/)).toBeVisible({ timeout: 30_000 });
  await expect(card).toBeVisible();
  expect(errors).toEqual([]);
});

test("the EM picks a person's 1-1 day on Capacity once an activity falls on it", async ({ page, context, request }) => {
  const errors = collectPageErrors(page);
  const { developer } = state;
  const original = (await (await getAs(request, "admin", "/api/settings/capacity")).json()).reservedActivities as unknown[];
  const oneToOne = {
    id: `e2e-${state.run}-one-to-one`,
    name: `E2E 1-1 ${state.run}`,
    group: "team",
    tracks: [],
    when: "personDay",
    notes: "",
    hours: { junior: { hours: 0.75, per: "sprint" }, senior: null, staff: null, engineeringManager: null },
  };
  const withOneToOne = await sendAs(request, "put", "admin", "/api/settings/capacity", {
    reservedActivities: [...original, oneToOne],
  });
  expect(withOneToOne.status()).toBe(200);
  try {
    await signIn(context, "em");
    await page.goto("/capacity");
    await expect(page.getByRole("heading", { name: "1-1 days" })).toBeVisible({ timeout: 30_000 });
    const picker = page.getByRole("combobox", { name: `1-1 day of ${developer.name}` });
    await expect(picker).toHaveValue("");
    const pickDay = async (value: string) => {
      const saved = page.waitForResponse((response) => response.url().includes("/api/people/one-to-one-day"));
      await picker.selectOption(value);
      expect((await saved).status()).toBe(200);
      await expect(picker).toBeEnabled({ timeout: 30_000 });
    };
    await pickDay("3");
    await page.reload();
    await expect(picker).toHaveValue("3", { timeout: 30_000 });
    await pickDay("");
    await page.reload();
    await expect(picker).toHaveValue("", { timeout: 30_000 });
  } finally {
    await sendAs(request, "put", "admin", "/api/settings/capacity", { reservedActivities: original });
  }
  expect(errors).toEqual([]);
});

test("My People shows the Capacity page numbers with a Jira refresh and the explainer", async ({ page, context }) => {
  const errors = collectPageErrors(page);
  await signIn(context, "em");
  await page.goto("/squad?tab=people");
  await expect(page.getByRole("button", { name: /Refresh from Jira|Reading Jira/ })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/Util %|Carried \/ New \/ Left/)).toHaveCount(0);
  const how = page.getByRole("button", { name: "How?" }).first();
  if (await how.count()) {
    await how.click();
    await expect(page.getByRole("heading", { name: "How capacity is counted" })).toBeVisible();
    await page.getByRole("button", { name: "Close" }).last().click();
  }
  expect(errors).toEqual([]);
});

test("every page opens without a page error", async ({ page, context }) => {
  const errors = collectPageErrors(page);
  await signIn(context, "admin");
  for (const path of ["/", "/capacity", "/squad", "/history", "/timeline", "/delivery", "/docs", "/user-management"]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBeLessThan(400);
    await page.waitForLoadState("networkidle");
  }
  expect(errors).toEqual([]);
});
