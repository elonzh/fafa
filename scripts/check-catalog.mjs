import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const dependencyFields = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
const manifestPaths = ["package.json"];

for (const directory of ["apps", "packages"]) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) manifestPaths.push(join(directory, entry.name, "package.json"));
  }
}

const violations = [];
for (const path of manifestPaths.sort()) {
  const manifest = JSON.parse(await readFile(path, "utf8"));
  for (const field of dependencyFields) {
    for (const [name, specifier] of Object.entries(manifest[field] ?? {})) {
      if (specifier === "catalog:" || specifier.startsWith("catalog:")) continue;
      if (specifier.startsWith("workspace:")) continue;
      violations.push(`${path}: ${field}.${name} 必须使用 catalog:，当前为 ${specifier}`);
    }
  }
}

if (violations.length > 0) {
  process.stderr.write(`${violations.join("\n")}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Catalog 依赖策略检查通过（${manifestPaths.length} 个 package.json）\n`);
}
