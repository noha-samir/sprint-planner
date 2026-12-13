/**
 * Version of the whole access registry (squads, users, squad accounts), used so two admins saving
 * Access at once do not silently overwrite each other: GET returns it, PUT sends it back.
 */
import { createHash } from "node:crypto";
import { stableStringify } from "@/lib/history/sameSnapshot";
import type { AccessRegistry } from "./registry";

/**
 * Short hash of the registry content (key order does not matter).
 * @param registry - The full, unscoped registry.
 */
export const accessRegistryVersion = (registry: AccessRegistry): string =>
  createHash("sha256")
    .update(stableStringify({ squads: registry.squads, users: registry.users, squadAccounts: registry.squadAccounts }))
    .digest("hex")
    .slice(0, 32);
