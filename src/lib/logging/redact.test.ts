import { describe, expect, it } from "vitest";
import { MAX_LOG_TEXT, redactField, redactText } from "./redact";

describe("log redaction", () => {
  it("masks emails but keeps the domain", () => {
    expect(redactText("user someone@example.com not found")).toBe("user s***@example.com not found");
  });

  it("removes credentials and token-like strings", () => {
    expect(redactText("Authorization: Basic dXNlcjpwYXNzd29yZA==")).toBe("Authorization: Basic [redacted]");
    expect(redactText(`token ${"a".repeat(48)} rejected`)).toBe("token [redacted] rejected");
  });

  it("replaces fields named like secrets", () => {
    expect(redactField("apiToken", "abc")).toBe("[redacted]");
    expect(redactField("password", "x")).toBe("[redacted]");
    expect(redactField("count", 3)).toBe(3);
  });

  it("cuts long text", () => {
    expect(String(redactField("reason", "word ".repeat(MAX_LOG_TEXT)))).toHaveLength(MAX_LOG_TEXT + 1);
  });
});
