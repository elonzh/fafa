import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const resolveWorkspaceEntry = (relativePath: string) => fileURLToPath(new URL(relativePath, import.meta.url));

const includeWechatIntegration = process.env.FAFA_WECHAT_INTEGRATION === "1";

export default defineConfig({
  resolve: {
    alias: {
      "@fafa/application": resolveWorkspaceEntry("./packages/application/src/index.ts"),
      "@fafa/assets": resolveWorkspaceEntry("./packages/assets/src/index.ts"),
      "@fafa/config": resolveWorkspaceEntry("./packages/config/src/index.ts"),
      "@fafa/domain": resolveWorkspaceEntry("./packages/domain/src/index.ts"),
      "@fafa/exporter": resolveWorkspaceEntry("./packages/exporter/src/index.ts"),
      "@fafa/i18n": resolveWorkspaceEntry("./packages/i18n/src/index.ts"),
      "@fafa/markdown": resolveWorkspaceEntry("./packages/markdown/src/index.ts"),
      "@fafa/renderer-wechat": resolveWorkspaceEntry("./packages/renderer-wechat/src/index.ts"),
      "@fafa/web-server": resolveWorkspaceEntry("./packages/web-server/src/index.ts"),
      "@fafa/wechat-adapter": resolveWorkspaceEntry("./packages/wechat-adapter/src/index.ts"),
      "@fafa/wechat-client": resolveWorkspaceEntry("./packages/wechat-client/src/index.ts"),
    },
  },
  test: {
    include: [
      "packages/*/src/__tests__/**/*.test.ts",
      "apps/*/src/__tests__/**/*.test.ts",
      "scripts/__tests__/**/*.test.ts",
    ],
    exclude: includeWechatIntegration
      ? []
      : ["packages/application/src/__tests__/wechat.integration.test.ts"],
    coverage: {
      reporter: ["text", "html"],
    },
  },
});
