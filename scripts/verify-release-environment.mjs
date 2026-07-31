import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateReleaseEnvironment } from "./release-environment.mjs";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(await readFile(resolve(repositoryRoot, "package.json"), "utf8"));
const expectedTarget = process.argv[2];

if (!expectedTarget) {
  throw new Error("用法：pnpm exec node scripts/verify-release-environment.mjs <platform-arch>");
}

const pnpmVersion = process.env.npm_config_user_agent?.match(/(?:^|\s)pnpm\/([^\s]+)/)?.[1] ?? "";
const errors = validateReleaseEnvironment({
  tag: process.env.CNB_BRANCH ?? "",
  version: manifest.version,
  expectedTarget,
  platform: process.platform,
  arch: process.arch,
  nodeVersion: process.version,
  pnpmVersion,
});

if (errors.length > 0) {
  for (const error of errors) process.stderr.write(`- ${error}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`发行环境验证通过：${expectedTarget} / ${process.version} / pnpm ${pnpmVersion}\n`);
}
