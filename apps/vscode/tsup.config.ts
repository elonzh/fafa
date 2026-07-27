import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/extension.ts"],
  format: ["cjs"],
  platform: "node",
  target: "node22",
  outDir: "dist",
  clean: true,
  sourcemap: true,
  dts: false,
  external: ["vscode", "sharp", "playwright-core"],
  noExternal: [/^@fafa\//],
  banner: {
    js: 'const __fafaImportMetaUrl = require("node:url").pathToFileURL(__filename).href;',
  },
  define: { "import.meta.url": "__fafaImportMetaUrl" },
});
