import { describe, expect, it } from "vitest";
import { compareUsersByTitle } from "./accessUserOrder";

describe("compareUsersByTitle", () => {
  it("orders BE → FE → Mobile → QC → Product → EM, and puts a missing title last", () => {
    const users = [
      { email: "pm@example.com", title: "Product Manager" },
      { email: "none@example.com", title: null },
      { email: "qc@example.com", title: "Quality Control" },
      { email: "be@example.com", title: "Backend" },
      { email: "fe@example.com", title: "Frontend" },
      { email: "em@example.com", title: "Engineering Manager" },
      { email: "mo@example.com", title: "Mobile" },
    ];
    expect(users.slice().sort(compareUsersByTitle).map((user) => user.email)).toEqual([
      "be@example.com",
      "fe@example.com",
      "mo@example.com",
      "qc@example.com",
      "pm@example.com",
      "em@example.com",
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
