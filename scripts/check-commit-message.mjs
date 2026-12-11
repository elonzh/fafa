import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const conventionalHeader =
  /^(?:build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(?:\([a-z0-9][a-z0-9._/-]*\))?!?: (?=.*[\u3400-\u9fff]).+$/u;
const breakingHeader =
  /^(?:build|chore|ci|docs|feat|fix|perf|refactor|revert|style|test)(?:\([a-z0-9][a-z0-9._/-]*\))?!:/u;

export function validateCommitMessage(message) {
  const lines = message.replaceAll("\r\n", "\n").split("\n");
  const header = lines[0]?.trim() ?? "";
  if (/^Merge\b/.test(header)) return [];

  const errors = [];
  if (!conventionalHeader.test(header)) {
    errors.push("标题必须遵循 <type>(<scope>): <中文说明>，例如 feat(cli): 优化预览交互");
  }
  if (header.length > 72) errors.push("提交标题不能超过 72 个字符");
  if (lines[1] !== "") errors.push("标题与正文之间必须保留一个空行");

  const body = lines
    .slice(2)
    .filter((line) => !line.startsWith("#"))
    .join("\n")
    .trim();
  if (body.length < 20 || !/[\u3400-\u9fff]/u.test(body)) {
    errors.push("提交正文必须使用中文清晰说明改动，且不能少于 20 个字符");
  }
  if (!body.includes("变更：")) errors.push("提交正文必须包含“变更：”章节");
  if (!body.includes("验证：")) errors.push("提交正文必须包含“验证：”章节");
  if (breakingHeader.test(header) && !/^BREAKING CHANGE:\s*\S/m.test(body)) {
    errors.push('破坏性变更标题包含 "!" 时，正文 footer 必须包含 "BREAKING CHANGE:" 说明');
  }
  return errors;
}

async function main() {
  const path = process.argv[2];
  if (!path) {
    process.stderr.write("缺少 Git 提交信息文件路径\n");
    process.exitCode = 1;
    return;
  }
  const errors = validateCommitMessage(await readFile(path, "utf8"));
  if (!errors.length) return;
  process.stderr.write(`提交信息不符合仓库规范：\n- ${errors.join("\n- ")}\n`);
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
