import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyAutomation } from "./automation-contract.mjs";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const errors = await verifyAutomation(repositoryRoot);

if (errors.length > 0) {
  for (const error of errors) process.stderr.write(`- ${error}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write("CNB Pull Request、main 构建与四平台标签发行配置验证通过\n");
}
