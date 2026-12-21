import tseslint from "typescript-eslint";

// Lint = syntax-level correctness rules (no type-aware rules, so it runs in seconds). Type errors are caught by tsc.
export default tseslint.config(
  { ignores: ["**/node_modules/**", "dist/**", "dist-electron/**", "release/**", "mobile/android/**", "mobile/ios/**", "mobile/.expo/**", "src/renderer/**", "src/main/**", "tools/**"] },
  ...tseslint.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}", "electron/**/*.ts", "mobile/src/**/*.{ts,tsx}", "tests/**/*.ts"],
    rules: {
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" }],
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-non-null-assertion": "off",
      "no-empty": ["error", { allowEmptyCatch: true }],
    },
  },
);
