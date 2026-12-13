import { describe, expect, it } from "vitest";
import { isCrossSiteWrite } from "./sameOrigin";

describe("isCrossSiteWrite", () => {
  const host = "planner.example.com";

  it("allows reads from anywhere", () => {
    expect(isCrossSiteWrite("GET", host, "https://evil.example.net", "cross-site")).toBe(false);
  });

  it("allows writes from the same origin", () => {
    expect(isCrossSiteWrite("POST", host, "https://planner.example.com", "same-origin")).toBe(false);
  });

  it("allows writes without browser headers (scripts)", () => {
    expect(isCrossSiteWrite("PUT", host, null, null)).toBe(false);
  });

  it("blocks writes from another site or a sibling subdomain", () => {
    expect(isCrossSiteWrite("POST", host, "https://evil.example.net", null)).toBe(true);
    expect(isCrossSiteWrite("DELETE", host, "https://other.example.com", "same-site")).toBe(true);
    expect(isCrossSiteWrite("PATCH", host, null, "cross-site")).toBe(true);
    expect(isCrossSiteWrite("POST", host, "null", null)).toBe(true);
  });
});
