import { describe, expect, it } from "vitest";
import { canEditPersonVacation, type VacationActor } from "./vacationAccess";

const actor = (partial: Partial<VacationActor>): VacationActor => ({
  role: "editor",
  globalAdmin: false,
  squadRole: "editor",
  canWrite: true,
  accountId: "me",
  ...partial,
});

describe("canEditPersonVacation", () => {
  it("lets an editor change only their own account", () => {
    expect(canEditPersonVacation(actor({}), "me")).toBe(true);
    expect(canEditPersonVacation(actor({}), "other")).toBe(false);
    expect(canEditPersonVacation(actor({ accountId: null }), "me")).toBe(false);
  });

  it("lets an engineering manager change anyone on the squad", () => {
    expect(canEditPersonVacation(actor({ role: "em", squadRole: "em", accountId: "lead" }), "other")).toBe(true);
  });

  it("refuses a reviewer", () => {
    expect(canEditPersonVacation(actor({ role: "reviewer", squadRole: "reviewer" }), "me")).toBe(false);
  });
});
