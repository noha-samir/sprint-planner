import { describe, expect, it } from "vitest";
import { PublicError } from "./publicError";
import { readJsonBody } from "./readJsonBody";

const post = (body: string, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/x", { method: "POST", body, headers });

describe("readJsonBody", () => {
  it("parses a small JSON body", async () => {
    await expect(readJsonBody(post('{"a":1}'))).resolves.toEqual({ a: 1 });
  });

  it("refuses a body over the limit with 413", async () => {
    const error = await readJsonBody(post(JSON.stringify({ text: "x".repeat(2000) })), 1000).catch((e) => e);
    expect(error).toBeInstanceOf(PublicError);
    expect((error as PublicError).status).toBe(413);
  });

  it("refuses early when the declared length is over the limit", async () => {
    const error = await readJsonBody(post("{}", { "content-length": "999999" }), 1000).catch((e) => e);
    expect((error as PublicError).status).toBe(413);
  });

  it("throws a SyntaxError for invalid JSON", async () => {
    await expect(readJsonBody(post("not json"))).rejects.toBeInstanceOf(SyntaxError);
  });
});
