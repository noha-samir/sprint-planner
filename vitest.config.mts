/** Vitest setup for the unit and route tests: Node environment, the `@` alias and a stub for `server-only`. */
import { fileURLToPath } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // Local tooling (agent worktrees under .claude/) is not part of the app.
    exclude: [...configDefaults.exclude, ".claude/**", "e2e/**"],
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./src/test/server-only-stub.js", import.meta.url)),
    },
  },
});
