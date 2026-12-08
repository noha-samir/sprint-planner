import { describe, expect, it } from "vitest";
import { compareUsersByTitle } from "./accessUserOrder";

describe("compareUsersByTitle", () => {
  it("orders Backend before Product Manager and puts a missing title last", () => {
    const users = [
      { email: "pm@example.com", title: "Product Manager" },
      { email: "none@example.com", title: null },
      { email: "be@example.com", title: "Backend" },
      { email: "em@example.com", title: "Engineering Manager" },
    ];
    expect(users.slice().sort(compareUsersByTitle).map((user) => user.email)).toEqual([
      "be@example.com",
      "em@example.com",
      "pm@example.com",
      "none@example.com",
    ]);
  });

  it("sorts the same title by email", () => {
    const users = [
      { email: "zoe@example.com", title: "Frontend" },
      { email: "amy@example.com", title: "Frontend" },
    ];
    expect(users.slice().sort(compareUsersByTitle).map((user) => user.email)).toEqual([
      "amy@example.com",
      "zoe@example.com",
    ]);
  });
});
