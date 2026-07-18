import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";

const bundledWorkspaceDependencies = [
  "@fafa/application",
  "@fafa/assets",
  "@fafa/cli",
  "@fafa/config",
  "@fafa/domain",
  "@fafa/markdown",
  "@fafa/renderer-wechat",
  "@fafa/wechat-adapter",
  "@fafa/wechat-client",
];

export default defineConfig({
  main: {
    build: {
      externalizeDeps: {
        exclude: bundledWorkspaceDependencies,
      },
      rollupOptions: {
        input: {
          index: resolve(import.meta.dirname, "src/main/index.ts"),
          cli: resolve(import.meta.dirname, "src/cli/index.ts"),
        },
        external: ["electron"],
        output: {
          entryFileNames: "[name].js",
        },
      },
    },
  },
  preload: {
    build: {
      externalizeDeps: true,
      rollupOptions: {
        input: resolve(import.meta.dirname, "src/preload/index.ts"),
        external: ["electron"],
        output: {
          format: "cjs",
          entryFileNames: "[name].cjs",
        },
      },
    },
  },
  renderer: {
    root: resolve(import.meta.dirname, "src/renderer"),
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@": resolve(import.meta.dirname, "src/renderer/src"),
      },
    },
  },
});
