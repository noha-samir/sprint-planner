/** The per-address connect time is raised for slow links and never lowered. */
import net from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { DB_CONNECT_ATTEMPT_MS, ensureConnectAttemptTimeout } from "./connectTimeout";

const original = net.getDefaultAutoSelectFamilyAttemptTimeout();

afterEach(() => {
  net.setDefaultAutoSelectFamilyAttemptTimeout(original);
});

describe("ensureConnectAttemptTimeout", () => {
  it("raises Node's 250 ms default", () => {
    net.setDefaultAutoSelectFamilyAttemptTimeout(250);
    expect(ensureConnectAttemptTimeout()).toBe(DB_CONNECT_ATTEMPT_MS);
  });

  it("keeps a larger value set elsewhere", () => {
    net.setDefaultAutoSelectFamilyAttemptTimeout(5000);
    expect(ensureConnectAttemptTimeout()).toBe(5000);
  });
});
