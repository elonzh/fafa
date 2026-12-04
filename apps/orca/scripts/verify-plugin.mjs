import { execFile } from "node:child_process";
import { cp, mkdir, readFile, rm } from "node:fs/promises";
import { isBuiltin } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pluginRoot = join(appRoot, "plugin");
const testStageRoot = join(appRoot, ".orca", "test-stage");

const workerSource = await readFile(join(pluginRoot, "dist", "worker.mjs"), "utf8");
const externalImports = [...workerSource.matchAll(/^\s*import\s+[^"']*from\s*["']([^"']+)["']/gm)]
  .map((match) => match[1])
  .filter((specifier) => specifier && !isBuiltin(specifier) && !specifier.startsWith("."));
if (externalImports.length > 0) {
  throw new Error(
    `Worker bundle must stay self-contained without non-builtin static imports: ${externalImports.join(", ")}`,
  );
}

async function runOrca(args) {
  const { stdout, stderr } = await execFileAsync("orca", args, {
    cwd: appRoot,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });
  if (stderr) process.stderr.write(stderr);
  const parsed = JSON.parse(stdout);
  if (!parsed.ok) {
    throw new Error(`orca ${args.join(" ")} failed: ${parsed.error?.message ?? stdout}`);
  }
  return parsed.result;
}

const validated = await runOrca(["plugin", "validate", pluginRoot, "--json"]);
if (!validated.valid) {
  throw new Error(`Orca plugin validation failed: ${JSON.stringify(validated.errors)}`);
}

const inspected = await runOrca(["plugin", "inspect", pluginRoot, "--json"]);
if (!inspected.contentHash) {
  throw new Error("Orca plugin inspect returned no contentHash");
}

const checked = await runOrca(["plugin", "check", pluginRoot, "--json"]);
for (const panel of checked.panels ?? []) {
  if ((panel.issues?.length ?? 0) > 0 || (panel.warnings?.length ?? 0) > 0) {
    throw new Error(
      `Orca panel check reported issues for ${panel.panel} (${panel.scenario}): ${JSON.stringify({
        issues: panel.issues,
        warnings: panel.warnings,
      })}`,
    );
  }
}

await rm(testStageRoot, { recursive: true, force: true });
await mkdir(join(testStageRoot, "tests"), { recursive: true });
try {
  await cp(pluginRoot, testStageRoot, { recursive: true, force: true });
  await cp(
    join(appRoot, "src/__tests__/worker.orca.test.ts"),
    join(testStageRoot, "tests/worker.orca.test.ts"),
  );
  await cp(
    join(appRoot, "src/__tests__/workspace.panel.test.tsx"),
    join(testStageRoot, "tests/workspace.panel.test.tsx"),
  );
  const tested = await runOrca(["plugin", "test", testStageRoot, "--json"]);
  process.stdout.write(
    `FaFa Orca 插件验证通过：key=${inspected.plugin?.pluginKey ?? "local.fafa"} hash=${inspected.contentHash.slice(0, 12)} panels=${(checked.panels ?? []).length} testFiles=${(tested.files ?? []).length}\n`,
  );
} finally {
  await rm(testStageRoot, { recursive: true, force: true });
}
