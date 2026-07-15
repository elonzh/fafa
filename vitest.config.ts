import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@fafa/application": new URL("./packages/application/src/index.ts", import.meta.url).pathname,
      "@fafa/config": new URL("./packages/config/src/index.ts", import.meta.url).pathname,
      "@fafa/domain": new URL("./packages/domain/src/index.ts", import.meta.url).pathname,
    },
  },
  test: {
    include: ["packages/**/*.test.ts", "apps/**/*.test.ts"],
    coverage: {
      reporter: ["text", "html"],
    },
  },
});
