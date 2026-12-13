import { describe, expect, it, vi } from "vitest";
import type { Session } from "next-auth";
import { getSessionAccess, canReadFromSession, canWriteFromSession } from "./server";

vi.mock("@/lib/access/registry", () => ({
  readAccessRegistry: vi.fn(async () => ({
    squads: [
      { id: "north", name: "V", emEmail: "a@example.com", pmEmails: [], hidden: false },
      { id: "south", name: "S", emEmail: "b@example.com", pmEmails: [], hidden: false },
    ],
    users: [],
    squadAccounts: [],
  })),
}));

describe("getSessionAccess", () => {
  it("derives allowed squads and roles from session user", () => {
    const session = {
      expires: "2099-01-01T00:00:00.000Z",
      user: {
        email: "u@example.com",
        role: "em",
        squadId: "south",
        globalAdmin: false,
        allowedSquads: ["south"],
        squadRoles: { south: "em" as const },
      },
    } as Session;
    const access = getSessionAccess(session);
    expect(access?.allowedSquads).toEqual(["south"]);
    expect(access?.squadRoles.south).toBe("em");
  });

  it("keeps an engineering manager on their own squad", () => {
    const access = getSessionAccess({
      expires: "2099-01-01T00:00:00.000Z",
      user: {
        email: "em@example.com",
        role: "em",
        squadId: "south",
        globalAdmin: false,
        allowedSquads: ["south", "north"],
        squadRoles: { south: "em", north: "editor" },
      },
    } as Session);
    expect(access?.allowedSquads).toEqual(["south"]);
    expect(access?.squadRoles).toEqual({ south: "em" });
    expect(canReadFromSession(access, "north")).toBe(false);
  });
});

describe("canReadFromSession / canWriteFromSession", () => {
  it("reviewer can read but not write", () => {
    const access = getSessionAccess({
      expires: "2099-01-01T00:00:00.000Z",
      user: {
        email: "u@example.com",
        role: "reviewer",
        squadId: "north",
        allowedSquads: ["north"],
        squadRoles: { north: "reviewer" },
      },
    } as Session);
    expect(canReadFromSession(access, "north")).toBe(true);
    expect(canWriteFromSession(access, "north")).toBe(false);
  });

  it("editor can read and write own squad only", () => {
    const access = getSessionAccess({
      expires: "2099-01-01T00:00:00.000Z",
      user: {
        email: "editor@example.com",
        role: "editor",
        squadId: "north",
        allowedSquads: ["north", "south"],
        squadRoles: { north: "editor", south: "reviewer" },
      },
    } as Session);
    expect(access?.allowedSquads).toEqual(["north"]);
    expect(canReadFromSession(access, "north")).toBe(true);
    expect(canWriteFromSession(access, "north")).toBe(true);
    expect(canReadFromSession(access, "south")).toBe(false);
    expect(canWriteFromSession(access, "south")).toBe(false);
  });
});
