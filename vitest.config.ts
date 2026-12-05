import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@fafa/application": new URL("./packages/application/src/index.ts", import.meta.url).pathname,
      "@fafa/assets": new URL("./packages/assets/src/index.ts", import.meta.url).pathname,
      "@fafa/config": new URL("./packages/config/src/index.ts", import.meta.url).pathname,
      "@fafa/domain": new URL("./packages/domain/src/index.ts", import.meta.url).pathname,
      "@fafa/exporter": new URL("./packages/exporter/src/index.ts", import.meta.url).pathname,
      "@fafa/i18n": new URL("./packages/i18n/src/index.ts", import.meta.url).pathname,
      "@fafa/markdown": new URL("./packages/markdown/src/index.ts", import.meta.url).pathname,
      "@fafa/renderer-wechat": new URL("./packages/renderer-wechat/src/index.ts", import.meta.url).pathname,
      "@fafa/web-server": new URL("./packages/web-server/src/index.ts", import.meta.url).pathname,
      "@fafa/wechat-adapter": new URL("./packages/wechat-adapter/src/index.ts", import.meta.url).pathname,
      "@fafa/wechat-client": new URL("./packages/wechat-client/src/index.ts", import.meta.url).pathname,
    },
  },
  test: {
    include: [
      "packages/*/src/__tests__/**/*.test.ts",
      "apps/*/src/__tests__/**/*.test.ts",
      "scripts/__tests__/**/*.test.ts",
    ],
    coverage: {
      reporter: ["text", "html"],
    },
  },
});
