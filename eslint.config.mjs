import { config } from "@remotion/eslint-config-flat";

export default [
  ...config,
  {
    // external reference repos (gitignored): upstream code, not ours to lint
    ignores: ["reference/**"],
  },
  {
    files: ["scripts/**/*.mjs"],
    languageOptions: { globals: { console: "readonly", process: "readonly", setTimeout: "readonly", clearTimeout: "readonly", WebSocket: "readonly" } },
  },
  {
    // untouched template copy from the reference repo (regression baseline): unused imports /
    // let bindings there are upstream style, not our bugs to churn on
    files: ["src/videos/bridge/**/*.ts", "src/videos/bridge/**/*.tsx"],
    rules: { "@typescript-eslint/no-unused-vars": "off", "prefer-const": "off" },
  },
];
