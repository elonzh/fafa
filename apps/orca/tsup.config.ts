import { defineConfig } from "tsup";

export default defineConfig([
  {
    entry: {
      worker: "src/worker.ts",
    },
    format: ["esm"],
    platform: "node",
    target: "node22",
    outDir: "plugin/dist",
    outExtension: () => ({ js: ".mjs" }),
    clean: true,
    sourcemap: false,
    dts: false,
    external: ["orca", "orca/worker"],
    noExternal: ["@fafa/i18n", "@fafa/domain", "yaml"],
    banner: {
      js: 'import { createRequire as __fafaCreateRequire } from "node:module"; const require = __fafaCreateRequire(import.meta.url);',
    },
  },
  {
    entry: {
      workspace: "src/panels/workspace.tsx",
    },
    format: ["esm"],
    platform: "neutral",
    target: "es2022",
    outDir: "plugin/dist",
    outExtension: () => ({ js: ".mjs" }),
    clean: false,
    sourcemap: false,
    dts: false,
    external: ["orca", "orca/jsx-runtime", "orca/jsx-dev-runtime"],
    noExternal: ["@fafa/i18n"],
    esbuildOptions(options) {
      options.jsx = "automatic";
      options.jsxImportSource = "orca";
    },
  },
  {
    entry: {
      "workspace.check": "src/panels/workspace.check.ts",
    },
    format: ["esm"],
    platform: "neutral",
    target: "es2022",
    outDir: "plugin/dist",
    outExtension: () => ({ js: ".mjs" }),
    clean: false,
    sourcemap: false,
    dts: false,
    external: ["orca", "orca/testing"],
  },
  {
    entry: {
      preview: "src/panels/preview.ts",
    },
    format: ["esm"],
    platform: "browser",
    target: "es2022",
    outDir: "plugin/dist",
    outExtension: () => ({ js: ".mjs" }),
    clean: false,
    sourcemap: false,
    dts: false,
    noExternal: ["@fafa/i18n"],
  },
]);
