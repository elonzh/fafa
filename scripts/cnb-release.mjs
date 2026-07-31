import { readFile, readdir } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CnbReleaseApi, expectedPublishedReleaseAssets } from "./cnb-release-api.mjs";
import { validateReleaseTag } from "./release-environment.mjs";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(await readFile(join(repositoryRoot, "package.json"), "utf8"));
const tag = process.env.CNB_BRANCH ?? "";
const commit = process.env.CNB_COMMIT ?? "";
const tagErrors = validateReleaseTag(tag, manifest.version);
if (tagErrors.length > 0) throw new Error(tagErrors.join("\n"));

const api = new CnbReleaseApi({
  endpoint: process.env.CNB_API_ENDPOINT ?? "https://api.cnb.cool",
  repo: process.env.CNB_REPO_SLUG,
  token: process.env.CNB_TOKEN,
});
const command = process.argv[2];

if (command === "upload-commit") {
  const path = resolve(process.argv[3] ?? "");
  const bytes = await readFile(path);
  await api.uploadCommitAsset({ commit, name: basename(path), bytes });
  process.stdout.write(`提交附件上传完成：${basename(path)}\n`);
} else if (command === "create-draft") {
  const notesPath = resolve(process.argv[3] ?? "");
  const notes = await readFile(notesPath, "utf8");
  await api.createOrReuseDraft({
    tag,
    commit,
    name: `FaFa ${tag}`,
    body: notes,
    prerelease: manifest.version.includes("-"),
  });
  process.stdout.write(`CNB 草稿 Release 已就绪：${tag}\n`);
} else if (command === "upload-release") {
  const directory = resolve(process.argv[3] ?? "");
  const expected = expectedPublishedReleaseAssets(manifest.version);
  const names = (await readdir(directory)).sort();
  if (JSON.stringify(names) !== JSON.stringify([...expected].sort())) {
    throw new Error(`待上传 Release 附件不完整：${names.join(", ")}`);
  }
  const release = await api.getReleaseByTag(tag);
  if (!release?.draft || release.tag_commitish !== commit) {
    throw new Error("只能向当前标签提交对应的 CNB 草稿 Release 上传附件");
  }
  for (const name of expected) {
    await api.uploadReleaseAsset({
      releaseId: release.id,
      name,
      bytes: await readFile(join(directory, name)),
    });
  }
  process.stdout.write(`CNB Release 附件上传完成：${expected.length} 个文件\n`);
} else if (command === "publish") {
  await api.publishRelease({ tag, commit, version: manifest.version });
  process.stdout.write(`CNB Release 已公开并设为 latest：${tag}\n`);
} else {
  throw new Error(
    "用法：node scripts/cnb-release.mjs <upload-commit|create-draft|upload-release|publish> [path]",
  );
}
