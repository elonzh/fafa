import { access, mkdir, readFile, rename } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expectedReleaseAssets } from "./release-assets.mjs";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(await readFile(join(repositoryRoot, "package.json"), "utf8"));
const target = join(repositoryRoot, "release", "assets");
await mkdir(target, { recursive: true });

for (const name of expectedReleaseAssets(manifest.version)) {
  const source = join(repositoryRoot, name);
  const destination = join(target, name);
  await access(source);
  try {
    await access(destination);
    throw new Error(`发行物目标已存在：${name}`);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  await rename(source, destination);
}

process.stdout.write(`四平台发行物已汇总到 ${target}\n`);
