import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".vinext/**",
    ".wrangler/**",
    "dist/**",
    "apps/*/.next/**",
    "apps/*/.cloudflare/**",
    "apps/*/dist/**",
    // Vendored, pinned upstream release input (linted and tested in its own repository).
    "apps/public-clean/**",
    "apps/*/.worker-package/**",
    ".artifacts/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Supabase Edge Functions are checked by the Deno project config.
    "supabase/functions/**",
  ]),
]);

export default eslintConfig;
