import { describe, expect, it } from "vitest";
import { isSignInAllowedEmail, normalizeEmailDomain } from "./signIn";

describe("normalizeEmailDomain", () => {
  it("accepts a domain and drops a leading @", () => {
    expect(normalizeEmailDomain("  @Example.com ")).toBe("example.com");
    expect(normalizeEmailDomain("team.example.co")).toBe("team.example.co");
  });

  it("rejects a name that is not a domain", () => {
    expect(normalizeEmailDomain("")).toBeNull();
    expect(normalizeEmailDomain("example")).toBeNull();
    expect(normalizeEmailDomain("not a domain")).toBeNull();
  });
});

describe("isSignInAllowedEmail", () => {
  it("matches the domain passed in", () => {
    expect(isSignInAllowedEmail("ada@example.com", "example.com")).toBe(true);
    expect(isSignInAllowedEmail("ada@other.com", "example.com")).toBe(false);
  });
});
