import eslint from "@eslint/js"
import { defineConfig } from "eslint/config"
import prettierConfig from "eslint-config-prettier"
import tseslint from "typescript-eslint"

export default defineConfig(
  eslint.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  {
    rules: {
      "@typescript-eslint/member-ordering": "error",
    },
  },
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
      },
    },
  },
  // The web platform's client and server render through the core they share and
  // never reach into each other, which is what keeps their markup the same; the
  // client's specs alone use the server, to check exactly that.
  {
    files: ["platforms/hx-platform-web-core/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [webPlatformPattern("client"), webPlatformPattern("server")] }],
    },
  },
  {
    files: ["platforms/hx-platform-web-client/src/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [webPlatformPattern("server")] }],
    },
  },
  {
    files: ["platforms/hx-platform-web-server/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [webPlatformPattern("client")] }],
    },
  },
  prettierConfig,
)

function webPlatformPattern(side) {
  return {
    group: [`@heleonix/hx-platform-web-${side}`, `**/hx-platform-web-${side}/**`],
    message: `Only the web platform's core is shared; the ${side} renders on its own.`,
  }
}
