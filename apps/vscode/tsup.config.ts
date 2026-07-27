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
  define: { "import.meta.url": '"file:///__fafa_vscode_bundle__"' },
});
