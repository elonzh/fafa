import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");
const packageLibUrl = pathToFileURL(join(repositoryRoot, "apps/cli/scripts/package-lib.mjs")).href;

interface PackageLibModule {
  CLI_NPM_PACKAGE_NAME: string;
  cliTarballFilename(version: string): string;
  collectCliRuntimeDependencies(root: string): Promise<{
    dependencies: Record<string, string>;
    dependencySources: Map<string, string>;
    internalPackages: string[];
  }>;
  createCliPublishManifest(version: string, dependencies: Record<string, string>): Record<string, unknown>;
}

describe("CLI npm package builder", () => {
  it("resolves all transitive third-party runtime dependencies from workspace catalog", async () => {
    const lib = (await import(packageLibUrl)) as PackageLibModule;
    const rootManifest = JSON.parse(await readFile(join(repositoryRoot, "package.json"), "utf8")) as {
      version: string;
    };

    const collected = await lib.collectCliRuntimeDependencies(repositoryRoot);
    expect(collected.internalPackages).toContain("@fafa/cli");
    expect(collected.internalPackages).toContain("@fafa/application");
    expect(collected.internalPackages).toContain("@fafa/renderer-wechat");
    expect(collected.internalPackages).toContain("@fafa/web-server");

    for (const requiredDep of [
      "beautiful-mermaid",
      "commander",
      "file-type",
      "gray-matter",
      "ignore",
      "juice",
      "mathjax",
      "playwright-core",
      "sharp",
      "shiki",
      "yaml",
      "zod",
    ]) {
      expect(collected.dependencies[requiredDep], `缺少依赖 ${requiredDep}`).toBeTruthy();
      expect(collected.dependencies[requiredDep]).not.toMatch(/^(?:workspace|catalog):/);
    }

    const publishManifest = lib.createCliPublishManifest(rootManifest.version, collected.dependencies);
    expect(lib.CLI_NPM_PACKAGE_NAME).toBe("@elonzh/fafa");
    expect(lib.cliTarballFilename("0.1.0")).toBe("elonzh-fafa-0.1.0.tgz");
    expect(publishManifest).toMatchObject({
      name: "@elonzh/fafa",
      version: rootManifest.version,
      type: "module",
      bin: { fafa: "./dist/bin.js" },
      files: ["dist", "themes", "web", "README.md", "LICENSE"],
      engines: { node: ">=22.12.0" },
      publishConfig: { access: "public" },
      repository: {
        type: "git",
        url: "https://github.com/elonzh/fafa.git",
        directory: "apps/cli",
      },
    });
  });
});
