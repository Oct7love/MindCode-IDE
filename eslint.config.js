import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";

export default tseslint.config(
  // Global ignores
  {
    ignores: [
      "dist/**",
      "release/**",
      "node_modules/**",
      "*.config.js",
      "*.config.ts",
    ],
  },

  // Base: all TS files
  js.configs.recommended,
  ...tseslint.configs.recommended,

  // Shared rules for all TS files
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports" },
      ],
      "@typescript-eslint/explicit-function-return-type": [
        "warn",
        {
          allowExpressions: true,
          allowTypedFunctionExpressions: true,
          allowHigherOrderFunctions: true,
          allowDirectConstAssertionInArrowFunctions: true,
          allowConciseArrowFunctionExpressionsStartingWithVoid: true,
        },
      ],
      // Allow intentional empty catch blocks; still flag other empty blocks.
      // (Replaces the previous no-op `no-empty-catch` typo rule.)
      "no-empty": ["error", { allowEmptyCatch: true }],
      "no-useless-catch": "error",
      "no-console": ["warn", { allow: ["warn", "error"] }],
    },
  },

  // Node globals for main/core/shared (main-process or shared/isomorphic code
  // that may be bundled into the main process).
  {
    files: ["src/main/**/*.ts", "src/core/**/*.ts", "src/shared/**/*.ts"],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },

  // "No DOM in main process" — scoped to src/main/** only.
  // src/core/** is intentionally excluded: several core modules are isomorphic
  // and run inside the renderer (e.g. lsp/client, github/client access
  // window.mindcode) or feature-detect `window`. Enforcing "core must not
  // depend on the renderer global" is tracked as an M3 architecture task
  // (docs/refactor/03_REFACTOR_ROADMAP.md), not a lint gate here.
  {
    files: ["src/main/**/*.ts"],
    rules: {
      "no-restricted-globals": [
        "error",
        { name: "document", message: "No DOM in main process." },
        { name: "window", message: "No DOM in main process." },
      ],
    },
  },

  // Renderer process (Browser/React)
  {
    files: ["src/renderer/**/*.{ts,tsx}"],
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": [
        "warn",
        { allowConstantExport: true },
      ],
    },
  },

  // M3 删除清单（docs/refactor/05_M2_M4_DESIGN.md §4.5）：这些模块 0 引用、即将整体删除，
  // 不为它们消 any。M3 删除模块时必须同时删掉本块。
  {
    files: [
      "src/renderer/contexts/**",
      "src/renderer/stores/createStore.ts",
      "src/renderer/i18n/**",
      "src/renderer/components/Composer/**",
      "src/renderer/components/StatusBarEnhanced.tsx",
      "src/core/extensions/**",
      "src/core/workspace/**",
      "src/core/collab/**",
      "src/core/remote/**",
      "src/core/learning/**",
      "src/core/ai/router.ts",
      "src/core/composer/**",
      "src/core/ai/tools/rollback.ts",
      "src/core/ai/tools/impact-analyzer.ts",
      "src/core/ai/tools/executor.ts",
      "src/core/ai/tools/audit-log.ts",
      "src/core/ai/tools/file-chunker.ts",
      "src/types/index.ts",
    ],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  }
);
