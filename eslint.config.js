// Watch-only lint (mls-lint-watch, Dec 2026). `npm run lint:report` runs this on changed files and never fails a build.
// No style rules here: eslint-config-prettier turns them off and Prettier owns formatting.
import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

// Plain .js/.mjs files are not type-checked, so no-undef stays on for them; these are the globals they may use.
const nodeGlobals = Object.fromEntries(
  [
    "AbortController",
    "Buffer",
    "TextDecoder",
    "TextEncoder",
    "URL",
    "URLSearchParams",
    "clearInterval",
    "clearTimeout",
    "console",
    "fetch",
    "performance",
    "process",
    "setInterval",
    "setTimeout",
    "structuredClone",
  ].map((name) => [name, "readonly"]),
);
const serviceWorkerGlobals = Object.fromEntries(
  ["Request", "Response", "URL", "caches", "clients", "console", "fetch", "location", "self"].map((name) => [name, "readonly"]),
);

export default defineConfig([
  globalIgnores(["dist/", ".verify-logs/", ".wrangler/", "learn-songs/", "ci-logs/", "tool-logs/"]),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    extends: [reactHooks.configs.flat.recommended],
  },
  {
    files: ["src/**/*.tsx"],
    extends: [reactRefresh.configs.vite],
    // A fast-refresh hint, not a bug: a warning, as in the Vite React template.
    rules: { "react-refresh/only-export-components": ["warn", { allowConstantExport: true }] },
  },
  {
    files: ["**/*.{js,mjs,cjs}"],
    languageOptions: { globals: nodeGlobals },
  },
  {
    files: ["public/**/*.js"],
    languageOptions: { globals: serviceWorkerGlobals },
  },
  prettier,
]);
