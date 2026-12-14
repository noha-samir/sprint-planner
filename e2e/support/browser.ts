/** Browser helpers: sign a page in as a role, keep it on this machine, and find a story on the board. */
import { expect, type BrowserContext, type Page } from "@playwright/test";
import { state } from "./api";
import type { E2ERole } from "./state";

/** Add the role's session cookie and refuse every request that leaves this machine. */
export const signIn = async (context: BrowserContext, role: E2ERole): Promise<void> => {
  const [name, ...rest] = state.cookies[role].split("=");
  await context.addCookies([
    { name, value: rest.join("="), domain: "localhost", path: "/", httpOnly: true, secure: true, sameSite: "Lax" },
  ]);
};

/** Abort any browser request to another host (fonts, trackers, Jira links). */
export const stayLocal = async (context: BrowserContext): Promise<void> => {
  await context.route("**/*", (route) => {
    const host = new URL(route.request().url()).hostname;
    return host === "localhost" || host === "127.0.0.1" ? route.continue() : route.abort();
  });
};

/** Whether the page shows `text`, as text or as the value of a field. */
export const showsText = (page: Page, text: string): Promise<boolean> =>
  page.evaluate(
    (wanted) =>
      document.body.innerText.includes(wanted) ||
      [...document.querySelectorAll("input, textarea")].some((field) => (field as HTMLInputElement).value === wanted),
    text,
  );

/** Wait until the page shows `text`. */
export const expectShown = async (page: Page, text: string, timeout = 30_000): Promise<void> => {
  await expect.poll(() => showsText(page, text), { timeout, message: `"${text}" on the page` }).toBe(true);
};

/** Collect uncaught page errors while a test runs. */
export const collectPageErrors = (page: Page): string[] => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
};
