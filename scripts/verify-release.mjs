import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateReleaseRepository } from "./release-contract.mjs";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const errors = await validateReleaseRepository(repositoryRoot);

if (errors.length > 0) {
  for (const error of errors) process.stderr.write(`- ${error}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write("统一版本、四平台发行物清单与 GitHub Release 草稿门禁验证通过\n");
}
