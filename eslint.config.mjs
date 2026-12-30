import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // A leading underscore marks a parameter or variable that is unused on purpose (kept for the call shape).
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
    },
  },
  // A person's home squad is written only by the person service's store.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/people/personHomeStore.ts", "src/**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "MemberExpression[object.property.name='personHome'][property.name=/^(create|createMany|upsert)$/]",
          message: "Write PersonHome rows through createPersonHome / upsertPersonHome in @/lib/people.",
        },
      ],
    },
  },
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
  // No browser pop-ups: messages and questions use showAlert / showConfirm / showPrompt from @/lib/ui/appDialog.
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: { "no-alert": "error" },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Local Claude Code tooling (agent worktrees), not part of the app:
    ".claude/**",
  ]),
]);

export default eslintConfig;
