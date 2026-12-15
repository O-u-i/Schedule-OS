import eslint from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "node_modules", "src-tauri/target", "src-tauri/gen", "runs/**", "local/**", "artifacts/**", "coverage/**", "installers/**"] },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2022,
      globals: { ...globals.browser }
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-explicit-any": "error"
    }
  },
  {
    files: ["src/features/**/*.ts"],
    ignores: ["**/*.{test,spec}.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{
        group: ["**/infrastructure/database/client", "@tauri-apps/plugin-sql"],
        message: "Put SQL in src/infrastructure/database and call the repository."
      }] }]
    }
  },
  {
    files: ["src/**/*.tsx"],
    ignores: ["**/*.{test,spec}.tsx"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{
        group: ["@tauri-apps/**", "**/infrastructure/database/**"],
        message: "Use a feature or platform service from React."
      }] }]
    }
  }
);
