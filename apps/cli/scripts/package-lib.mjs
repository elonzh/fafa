import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "yaml";

export const CLI_NPM_PACKAGE_NAME = "@elonzh/fafa";

export function cliTarballFilename(version) {
  return `elonzh-fafa-${version}.tgz`;
}

export async function collectCliRuntimeDependencies(repositoryRoot) {
  const workspaceConfig = parse(await readFile(join(repositoryRoot, "pnpm-workspace.yaml"), "utf8"));
  const catalog = workspaceConfig?.catalog ?? {};

  const workspacePackages = new Map();
  for (const parent of ["apps", "packages"]) {
    const parentDir = join(repositoryRoot, parent);
    const entries = await readdir(parentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const packageDir = join(parentDir, entry.name);
      const manifest = JSON.parse(await readFile(join(packageDir, "package.json"), "utf8"));
      workspacePackages.set(manifest.name, { dir: packageDir, manifest });
    }
  }

  const cliEntry = workspacePackages.get("@fafa/cli");
  if (!cliEntry) {
    throw new Error("未找到 workspace 包 @fafa/cli");
  }

  const visited = new Set();
  const queue = ["@fafa/cli"];
  const dependencies = new Map();
  const dependencySources = new Map();

  while (queue.length > 0) {
    const currentName = queue.shift();
    if (!currentName || visited.has(currentName)) continue;
    visited.add(currentName);

    const current = workspacePackages.get(currentName);
    if (!current) {
      throw new Error(`未找到被引用的内部 workspace 包：${currentName}`);
    }

    for (const [depName, specifier] of Object.entries(current.manifest.dependencies ?? {})) {
      if (typeof specifier !== "string") continue;
      if (specifier.startsWith("workspace:")) {
        queue.push(depName);
        continue;
      }

      let resolved = specifier;
      if (specifier === "catalog:") {
        resolved = catalog[depName];
        if (typeof resolved !== "string" || resolved.length === 0) {
          throw new Error(`pnpm-workspace.yaml catalog 缺少依赖版本：${depName}`);
        }
      } else if (specifier.startsWith("catalog:")) {
        const catalogName = specifier.slice("catalog:".length);
        resolved = workspaceConfig?.catalogs?.[catalogName]?.[depName];
        if (typeof resolved !== "string" || resolved.length === 0) {
          throw new Error(`pnpm-workspace.yaml catalogs.${catalogName} 缺少依赖版本：${depName}`);
        }
      }

      const previous = dependencies.get(depName);
      if (previous && previous !== resolved) {
        throw new Error(`依赖 ${depName} 解析出冲突版本：${previous} vs ${resolved}`);
      }
      dependencies.set(depName, resolved);
      if (!dependencySources.has(depName)) {
        dependencySources.set(depName, join(current.dir, "node_modules", depName));
      }
    }
  }

  const sortedDependencies = Object.fromEntries(
    [...dependencies.entries()].sort(([left], [right]) => left.localeCompare(right)),
  );
  return {
    dependencies: sortedDependencies,
    dependencySources,
    internalPackages: [...visited].sort(),
  };
}

export function createCliPublishManifest(version, dependencies) {
  return {
    name: CLI_NPM_PACKAGE_NAME,
    version,
    description: "Local-first WeChat Official Account Markdown draft CLI and local Web Workbench",
    license: "MIT",
    type: "module",
    bin: {
      fafa: "./dist/bin.js",
    },
    main: "./dist/index.js",
    exports: {
      ".": {
        import: "./dist/index.js",
      },
    },
    files: ["dist", "themes", "web", "README.md", "LICENSE"],
    engines: {
      node: ">=22.12.0",
    },
    keywords: [
      "fafa",
      "wechat",
      "wechat-official-account",
      "markdown",
      "obsidian",
      "cli",
      "draft",
      "微信公众号",
    ],
    repository: {
      type: "git",
      url: "https://github.com/elonzh/fafa.git",
      directory: "apps/cli",
    },
    homepage: "https://elonzh.github.io/fafa/",
    bugs: {
      url: "https://github.com/elonzh/fafa/issues",
    },
    publishConfig: {
      access: "public",
      registry: "https://registry.npmjs.org/",
    },
    dependencies,
  };
}
