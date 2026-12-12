import { describe, expect, it } from "vitest";
import { buildJiraBasicAuthHeader, normalizeJiraSiteUrl } from "./credentials";

describe("normalizeJiraSiteUrl", () => {
  it("adds https when missing", () => {
    expect(normalizeJiraSiteUrl("example.atlassian.net")).toBe("https://example.atlassian.net");
  });

  it("strips trailing slash", () => {
    expect(normalizeJiraSiteUrl("https://example.atlassian.net/")).toBe("https://example.atlassian.net");
  });

  it("refuses anything that is not a plain Jira Cloud site", () => {
    for (const raw of [
      "https://evil.com",
      "http://example.atlassian.net",
      "https://example.atlassian.net.evil.com",
      "https://example.atlassian.net:8443",
      "https://user:pass@example.atlassian.net",
      "https://example.atlassian.net/rest",
      "https://localhost",
      "https://169.254.169.254",
      "not a url",
    ]) {
      expect(normalizeJiraSiteUrl(raw), raw).toBe("");
    }
  });

  it("lower-cases the host", () => {
    expect(normalizeJiraSiteUrl("HTTPS://Example.Atlassian.NET")).toBe("https://example.atlassian.net");
  });
});

describe("buildJiraBasicAuthHeader", () => {
  it("builds Basic auth header", () => {
    const header = buildJiraBasicAuthHeader({
      siteUrl: "https://example.atlassian.net",
      email: "user@example.com",
      apiToken: "secret",
    });
    expect(header).toMatch(/^Basic /);
  });
});
