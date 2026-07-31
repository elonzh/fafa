# 安装

## CLI

当前开发阶段从源码运行 CLI，需要 Node.js 22、pnpm 11 和 Task：

```sh
pnpm install
task dev:install:cli
fafa --version
```

`task dev:install:cli` 构建 CLI 并把 `apps/cli/dist/bin.js` 链接到 `~/.local/bin/fafa`。确保 `~/.local/bin` 已加入 `PATH`；卸载使用 `task dev:uninstall:cli`。不安装链接时，也可以在仓库中使用 `pnpm fafa`。

## VS Code 扩展

CNB `main` 流水线会构建并实际验证 `linux-x64` VSIX，并把它保存为 Commit 开发附件；其他平台也可以在对应系统上从源码构建：

- `darwin-arm64`
- `darwin-x64`
- `win32-x64`
- `linux-x64`

在 VS Code 中运行“Extensions: Install from VSIX...”，选择构建得到的文件。正式版本的权威下载源是 [CNB Releases](https://cnb.cool/elonzh/fafa/-/releases)；标签流水线成功后会同时提供四个平台 VSIX 与 `SHA256SUMS`。不要把 `main` Commit 附件当作正式版本。

从源码构建当前平台扩展：

```sh
pnpm install
task vscode:verify
```

产物位于 `release/fafa-vscode-<version>-<platform>-<arch>.vsix`。离线 `check` 与 `render` 不需要公众号账号或网络。

## Codex Skills

运行 `task dev:install:skill` 会把仓库内两个 Skill 链接到用户目录：

```text
~/.agents/skills/fafa
~/.agents/skills/creating-fafa-themes
```

`fafa` 负责通用文章、主题、导出和公众号草稿工作流；`creating-fafa-themes` 负责创建或改进主题，并强制使用标准样稿实际查看 390 CSS px 与 760 CSS px PNG。卸载使用 `task dev:uninstall:skill`。`task dev:install` 和 `task dev:uninstall` 可以成组管理 CLI 与两个 Skill。
