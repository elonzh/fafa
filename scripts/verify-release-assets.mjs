import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateReleaseAssetNames } from "./release-assets.mjs";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const assetDirectory = resolve(process.argv[2] ?? join(repositoryRoot, "release-assets"));
const rootManifest = JSON.parse(await readFile(join(repositoryRoot, "package.json"), "utf8"));
const version = process.argv[3] ?? rootManifest.version;
const entries = await readdir(assetDirectory, { withFileTypes: true });
const names = entries
  .filter((entry) => entry.isFile() && entry.name !== "SHA256SUMS")
  .map((entry) => entry.name);
const errors = validateReleaseAssetNames(names, version);

if (errors.length > 0) {
  for (const error of errors) process.stderr.write(`- ${error}\n`);
  process.exitCode = 1;
} else {
  const lines = await Promise.all(
    [...names].sort().map(async (name) => {
      const bytes = await readFile(join(assetDirectory, name));
      return `${createHash("sha256").update(bytes).digest("hex")}  ${basename(name)}`;
    }),
  );
  await writeFile(join(assetDirectory, "SHA256SUMS"), `${lines.join("\n")}\n`);
  process.stdout.write(`发行物完整性与 SHA-256 清单验证通过：${names.length} 个文件\n`);
}
