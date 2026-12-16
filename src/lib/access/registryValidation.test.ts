import { describe, expect, it } from "vitest";
import { parseUserManagementWriteBody } from "./registryValidation";

describe("parseUserManagementWriteBody pmEmails", () => {
  it("defaults missing pmEmails to [] and normalizes emails", () => {
    const parsed = parseUserManagementWriteBody({
      squads: [{ id: "north", name: "Alpha", emEmail: "em@example.com" }],
      users: [{ email: "admin@example.com", role: "super_admin", squadId: "north" }],
      squadAccounts: [],
    });
    expect(parsed.squads[0]?.pmEmails).toEqual([]);
  });

  it("accepts a list of PM emails", () => {
    const parsed = parseUserManagementWriteBody({
      squads: [
        {
          id: "north",
          name: "Alpha",
          emEmail: "em@example.com",
          pmEmails: ["  PM@Example.com ", "other@example.com"],
        },
      ],
      users: [{ email: "admin@example.com", role: "super_admin", squadId: "north" }],
      squadAccounts: [],
    });
    expect(parsed.squads[0]?.pmEmails).toEqual(["pm@example.com", "other@example.com"]);
  });
});

describe("parseUserManagementWriteBody squad icon", () => {
  const body = (icon: unknown) => ({
    squads: [{ id: "north", name: "Alpha", emEmail: "em@example.com", icon }],
    users: [{ email: "admin@example.com", role: "super_admin", squadId: "north" }],
    squadAccounts: [],
  });

  it("accepts an icon from the set, null, or none", () => {
    expect(parseUserManagementWriteBody(body("🚀")).squads[0]?.icon).toBe("🚀");
    expect(parseUserManagementWriteBody(body(null)).squads[0]?.icon).toBeNull();
    expect(parseUserManagementWriteBody(body(undefined)).squads[0]?.icon).toBeUndefined();
  });

  it("refuses an icon outside the set", () => {
    expect(() => parseUserManagementWriteBody(body("not-an-icon"))).toThrow();
  });
});
