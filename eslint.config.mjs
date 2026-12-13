import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // The issue tracker (Jira today) is reached only through src/lib/tracker, so it can be swapped.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/integrations/jira/**", "src/lib/tracker/**", "src/**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/lib/integrations/jira/*", "**/integrations/jira/*"],
              message: "Import from @/lib/tracker (server) or @/lib/tracker/shared (browser-safe) instead.",
            },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
