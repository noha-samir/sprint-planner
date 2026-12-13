import { describe, expect, it } from "vitest";
import type { AccessRegistry } from "./registry";
import { accessRegistryVersion } from "./registryVersion";

const registry = (name: string): AccessRegistry =>
  ({
    squads: [{ id: "alpha", name }],
    users: [{ email: "a@example.com", role: "em", squadId: "alpha" }],
    squadAccounts: [],
  }) as unknown as AccessRegistry;

describe("accessRegistryVersion", () => {
  it("is the same for the same content, whatever the key order", () => {
    const reordered = JSON.parse(JSON.stringify(registry("Alpha")), (_k, v) =>
      v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse()) : v,
    );
    expect(accessRegistryVersion(reordered)).toBe(accessRegistryVersion(registry("Alpha")));
  });

  it("changes when the content changes", () => {
    expect(accessRegistryVersion(registry("Beta"))).not.toBe(accessRegistryVersion(registry("Alpha")));
  });
});
