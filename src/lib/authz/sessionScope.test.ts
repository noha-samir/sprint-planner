import { describe, expect, it } from "vitest";
import { memberSessionScope, signInSquadsForMemberships } from "./sessionScope";

describe("memberSessionScope", () => {
  it("uses the role on the opened squad, not the highest role elsewhere", () => {
    const scope = memberSessionScope(
      [
        { squadId: "alpha", role: "em" },
        { squadId: "beta", role: "reviewer" },
      ],
      "beta",
    );
    expect(scope).toEqual({
      role: "reviewer",
      squadId: "beta",
      allowedSquads: ["beta"],
      squadRoles: { beta: "reviewer" },
    });
  });

  it("gives EM only on the squad where they are EM", () => {
    expect(
      memberSessionScope(
        [
          { squadId: "alpha", role: "em" },
          { squadId: "beta", role: "editor" },
        ],
        "alpha",
      ),
    ).toMatchObject({ role: "em", allowedSquads: ["alpha"], squadRoles: { alpha: "em" } });
  });

  it("refuses a squad the person is not a member of", () => {
    expect(memberSessionScope([{ squadId: "alpha", role: "em" }], "beta")).toBeNull();
    expect(memberSessionScope([{ squadId: "alpha", role: "em" }], null)).toBeNull();
  });

  it("keeps editors (with no EM role) out of squads where they only review", () => {
    const memberships = [
      { squadId: "alpha", role: "editor" as const },
      { squadId: "beta", role: "reviewer" as const },
    ];
    expect(signInSquadsForMemberships(memberships).map((m) => m.squadId)).toEqual(["alpha"]);
    expect(memberSessionScope(memberships, "beta")).toBeNull();
  });
});
