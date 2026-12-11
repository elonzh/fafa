import { execFile, spawn } from "node:child_process";
import { access, cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { CLI_NPM_PACKAGE_NAME, cliTarballFilename, collectCliRuntimeDependencies } from "./package-lib.mjs";

const execFileAsync = promisify(execFile);
const cliRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repositoryRoot = resolve(cliRoot, "../..");
const rootManifest = JSON.parse(await readFile(join(repositoryRoot, "package.json"), "utf8"));
const tarball = resolve(
  process.argv[2] ?? join(repositoryRoot, "out", "cli-npm", cliTarballFilename(rootManifest.version)),
);
const workspaceTmp = await realpath(await mkdtemp(join(tmpdir(), "fafa-cli-verify-")));

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function runPackagedCli(binPath, args) {
  const result = await execFileAsync(process.execPath, [binPath, ...args], {
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
    env: {
      ...process.env,
      FAFA_INTERNAL_THEMES_DIR: "",
    },
  });
  return result;
}

try {
  await access(tarball);
  const extracted = join(workspaceTmp, "extracted");
  await mkdir(extracted, { recursive: true });
  await execFileAsync("tar", ["-xzf", tarball, "-C", extracted], { encoding: "utf8" });

  const pkgDir = join(extracted, "package");
  const packagedManifest = JSON.parse(await readFile(join(pkgDir, "package.json"), "utf8"));

  assert(
    packagedManifest.name === CLI_NPM_PACKAGE_NAME,
    `npm 包名必须为 ${CLI_NPM_PACKAGE_NAME}，当前为 ${packagedManifest.name}`,
  );
  assert(
    packagedManifest.version === rootManifest.version,
    `npm 包版本必须等于根版本 ${rootManifest.version}，当前为 ${packagedManifest.version}`,
  );
  assert(!packagedManifest.private, "npm 包不得标记 private");
  assert(packagedManifest.type === "module", "npm 包必须声明 type: module");
  assert(packagedManifest.bin?.fafa === "./dist/bin.js", "npm 包必须导出 fafa -> ./dist/bin.js");
  assert(packagedManifest.publishConfig?.access === "public", "npm 包必须声明 publishConfig.access=public");
  assert(packagedManifest.engines?.node === ">=22.12.0", "npm 包必须声明 engines.node >=22.12.0");
  assert(
    packagedManifest.repository?.url === "https://github.com/elonzh/fafa.git",
    "npm 包必须声明公开 GitHub repository 以支持 OIDC Trusted Publishing",
  );

  for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
    for (const [dep, spec] of Object.entries(packagedManifest[field] ?? {})) {
      assert(
        typeof spec === "string" && !spec.startsWith("workspace:") && !spec.startsWith("catalog:"),
        `npm 包 ${field}.${dep} 不得残留 workspace/catalog 协议：${spec}`,
      );
    }
  }

  for (const requiredDep of [
    "beautiful-mermaid",
    "commander",
    "file-type",
    "gray-matter",
    "ignore",
    "juice",
    "mathjax",
    "playwright-core",
    "remark-gfm",
    "remark-math",
    "remark-parse",
    "sharp",
    "shiki",
    "unified",
    "yaml",
    "zod",
  ]) {
    assert(
      typeof packagedManifest.dependencies?.[requiredDep] === "string",
      `npm 包缺少运行时依赖：${requiredDep}`,
    );
  }

  await Promise.all(
    [
      "dist/bin.js",
      "dist/index.js",
      "web/index.html",
      "web/manifest.webmanifest",
      "web/icon.svg",
      "README.md",
      "LICENSE",
    ].map((rel) => access(join(pkgDir, rel))),
  );

  const binPath = join(pkgDir, "dist", "bin.js");
  const binSource = await readFile(binPath, "utf8");
  assert(binSource.startsWith("#!/usr/bin/env node\n"), "dist/bin.js 必须包含 Node shebang");
  if (process.platform !== "win32") {
    const binStat = await stat(binPath);
    assert((binStat.mode & 0o111) !== 0, "dist/bin.js 必须具备可执行权限");
  }

  const distFiles = (await readdir(join(pkgDir, "dist"))).filter((name) => name.endsWith(".js"));
  assert(distFiles.length >= 2, "dist 目录必须包含编译后的 JS 产物");
  let combinedBundle = "";
  for (const file of distFiles) {
    const source = await readFile(join(pkgDir, "dist", file), "utf8");
    combinedBundle += `\n${source}`;
    assert(!/from\s*["']@fafa\//.test(source), `打包产物 ${file} 不得残留 @fafa/* 静态导入`);
    assert(!source.includes("workspace:*"), `打包产物 ${file} 不得包含 workspace:* 元数据`);
    assert(
      !/shiki\/engine\/javascript|@shikijs\/engine-javascript/.test(source),
      `打包产物 ${file} 不得使用 Shiki JavaScript 正则引擎`,
    );
  }
  assert(
    combinedBundle.includes("shiki/wasm") || combinedBundle.includes("oniguruma"),
    "打包产物必须保留 Shiki Oniguruma/WASM 引擎",
  );

  const authoritativeThemesDir = join(repositoryRoot, "packages/renderer-wechat/themes");
  const expectedThemes = (await readdir(authoritativeThemesDir)).sort();
  const packagedThemes = (await readdir(join(pkgDir, "themes"))).sort();
  assert(
    JSON.stringify(packagedThemes) === JSON.stringify(expectedThemes),
    `打包主题清单与权威目录不一致：${packagedThemes.join(", ")}`,
  );
  for (const themeFile of expectedThemes) {
    const [expectedCss, packagedCss] = await Promise.all([
      readFile(join(authoritativeThemesDir, themeFile), "utf8"),
      readFile(join(pkgDir, "themes", themeFile), "utf8"),
    ]);
    assert(packagedCss === expectedCss, `打包主题内容与权威源不一致：${themeFile}`);
  }

  // Link only third-party runtime dependencies (never @fafa/*) to verify standalone execution offline.
  const { dependencySources } = await collectCliRuntimeDependencies(repositoryRoot);
  const pkgNodeModules = join(pkgDir, "node_modules");
  await mkdir(pkgNodeModules, { recursive: true });
  for (const depName of Object.keys(packagedManifest.dependencies ?? {})) {
    const sourcePath = dependencySources.get(depName);
    assert(sourcePath, `无法定位运行时依赖源码目录：${depName}`);
    const realSource = await realpath(sourcePath);
    const targetPath = join(pkgNodeModules, depName);
    await mkdir(dirname(targetPath), { recursive: true });
    await symlink(realSource, targetPath, process.platform === "win32" ? "junction" : "dir");
  }

  const versionResult = await runPackagedCli(binPath, ["--version"]);
  assert(
    versionResult.stdout.trim() === rootManifest.version,
    `fafa --version 输出不匹配：${versionResult.stdout.trim()}`,
  );

  const optionsResult = await runPackagedCli(binPath, ["--json", "options"]);
  const optionsPayload = JSON.parse(optionsResult.stdout);
  assert(optionsPayload.ok === true, "fafa options 必须返回 ok=true");
  const presetIds = new Set(optionsPayload.data.themes.map((entry) => entry.id));
  for (const expectedPreset of ["default", "minimal", "warm", "tech", "elegant", "green", "official"]) {
    assert(presetIds.has(expectedPreset), `打包 CLI 缺少内置主题：${expectedPreset}`);
  }
  assert(
    Array.isArray(optionsPayload.data.codeThemes) && optionsPayload.data.codeThemes.length >= 8,
    "options.codeThemes 校验失败",
  );
  assert(
    Array.isArray(optionsPayload.data.imageCaptions) && optionsPayload.data.imageCaptions.length >= 6,
    "options.imageCaptions 校验失败",
  );

  const sampleProject = join(workspaceTmp, "getting-started");
  await cp(join(repositoryRoot, "examples", "getting-started"), sampleProject, {
    recursive: true,
    force: true,
    filter: (source) => !source.split(/[\\/]/).includes(".fafa"),
  });

  const checkResult = await runPackagedCli(binPath, [
    "--json",
    "--project",
    sampleProject,
    "check",
    "content/markdown-syntax.md",
  ]);
  const checkPayload = JSON.parse(checkResult.stdout);
  assert(checkPayload.ok === true, "打包 CLI check markdown-syntax.md 失败");

  const renderResult = await runPackagedCli(binPath, [
    "--json",
    "--project",
    sampleProject,
    "render",
    "content/markdown-syntax.md",
  ]);
  const renderPayload = JSON.parse(renderResult.stdout);
  assert(renderPayload.ok === true, "打包 CLI render markdown-syntax.md 失败");
  const previewHtml = await readFile(renderPayload.data.output, "utf8");
  assert(previewHtml.includes("data:image/png;base64,"), "渲染预览缺少内联 PNG（Mermaid/LaTeX/图片）");
  assert(!/<script\b/i.test(previewHtml), "渲染预览不得包含 <script>");
  assert(!/<svg\b/i.test(previewHtml), "渲染预览不得包含内嵌 <svg>");

  const exportResult = await runPackagedCli(binPath, [
    "--json",
    "--project",
    sampleProject,
    "export",
    "content/hello-fafa.md",
    "--format",
    "html",
  ]);
  const exportPayload = JSON.parse(exportResult.stdout);
  assert(exportPayload.ok === true, "打包 CLI export html 失败");
  await access(exportPayload.data.output);

  const browserStatusResult = await runPackagedCli(binPath, [
    "--json",
    "--home",
    join(workspaceTmp, "fafa-home"),
    "browser",
    "status",
  ]);
  const browserStatusPayload = JSON.parse(browserStatusResult.stdout);
  assert(browserStatusPayload.ok === true, "打包 CLI browser status 失败");

  // Verify packaged local Web Workbench server boots cleanly, serves static UI, enforces auth, and renders preview
  const webHome = join(workspaceTmp, "fafa-web-home");
  const webChild = spawn(
    process.execPath,
    [binPath, "--json", "--home", webHome, "ui", "--foreground", "--no-open", "--port", "0", sampleProject],
    {
      env: { ...process.env, FAFA_INTERNAL_THEMES_DIR: "" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let childExited = false;
  let resolveExit;
  const childExitPromise = new Promise((onExit) => {
    resolveExit = onExit;
  });
  webChild.once("error", (error) => {
    childExited = true;
    resolveExit({ error, code: null, signal: null });
  });
  webChild.once("exit", (code, signal) => {
    childExited = true;
    resolveExit({ error: null, code, signal });
  });

  try {
    const startPayload = await new Promise((resolveStart, rejectStart) => {
      let settled = false;
      let stdoutBuf = "";
      let stderrBuf = "";
      const settle = (fn, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(value);
      };
      const timer = setTimeout(() => {
        settle(rejectStart, new Error(`打包 CLI 启动 Web 工作台超时: ${stderrBuf}`));
      }, 15_000);
      webChild.stdout.on("data", (chunk) => {
        stdoutBuf += chunk.toString("utf8");
        const trimmed = stdoutBuf.trim();
        if (!trimmed) return;
        try {
          const parsed = JSON.parse(trimmed);
          settle(resolveStart, parsed);
        } catch {
          // Wait for complete JSON output
        }
      });
      webChild.stderr.on("data", (chunk) => {
        stderrBuf += chunk.toString("utf8");
      });
      childExitPromise.then(({ error, code, signal }) => {
        if (error) {
          settle(rejectStart, new Error(`打包 CLI 启动 Web 工作台进程失败: ${error.message}`));
        } else {
          settle(
            rejectStart,
            new Error(`打包 CLI Web 工作台提前退出 (code=${code}, signal=${signal}): ${stderrBuf}`),
          );
        }
      });
    });

    assert(startPayload.ok === true, "打包 CLI ui 启动必须返回 ok=true");
    const baseUrl = startPayload.data.url;
    const launchUrl = startPayload.data.launchUrl;
    const libraryId = startPayload.data.libraryId;
    assert(
      typeof baseUrl === "string" && baseUrl.startsWith("http://127.0.0.1:"),
      "Web 服务必须监听 127.0.0.1",
    );

    const indexRes = await fetch(`${baseUrl}/`, { signal: AbortSignal.timeout(10_000) });
    assert(indexRes.status === 200, "Web 工作台首页必须返回 200");
    const indexHtml = await indexRes.text();
    assert(indexHtml.includes('<div id="root"></div>'), "Web 工作台首页必须包含已构建的前端挂载点");
    assert(indexHtml.includes("manifest.webmanifest"), "Web 工作台首页必须声明 PWA manifest");

    const crossOriginRes = await fetch(`${baseUrl}/api/bootstrap`, {
      headers: { origin: "https://evil.example" },
      signal: AbortSignal.timeout(10_000),
    });
    assert(crossOriginRes.status === 403, "跨站 Origin 访问 /api/bootstrap 必须返回 403");

    assert(
      launchUrl === `${baseUrl}/libraries/${encodeURIComponent(libraryId)}`,
      "launchUrl 必须为可直接复用的本地内容库地址",
    );

    const previewRes = await fetch(
      `${baseUrl}/api/libraries/${encodeURIComponent(libraryId)}/preview?path=content/hello-fafa.md`,
      { signal: AbortSignal.timeout(10_000) },
    );
    assert(previewRes.status === 200, "本地直连请求文章预览必须返回 200");
    const previewJson = await previewRes.json();
    assert(
      previewJson.ok === true && typeof previewJson.data?.previewHtml === "string",
      "打包 Web 工作台预览接口返回异常",
    );
  } finally {
    if (!childExited) {
      webChild.kill("SIGTERM");
      const killTimer = setTimeout(() => {
        if (!childExited) webChild.kill("SIGKILL");
      }, 5_000);
      await childExitPromise;
      clearTimeout(killTimer);
    }
  }

  process.stdout.write(
    `Verified npm CLI package ${CLI_NPM_PACKAGE_NAME}@${rootManifest.version}: ${tarball}\n`,
  );
} finally {
  await rm(workspaceTmp, { recursive: true, force: true });
}
