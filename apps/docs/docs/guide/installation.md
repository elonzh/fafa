# 安装

## CLI（npm）

生产环境直接通过 npm 全局安装（需要 Node.js 22 或更高版本）：

```sh
npm install -g @elonzh/fafa
fafa --version
```

不需要全局安装时，也可以用 `npx` 单次运行：

```sh
npx @elonzh/fafa --version
```

升级或卸载：

```sh
npm install -g @elonzh/fafa@latest
npm uninstall -g @elonzh/fafa
```

### 从源码运行（开发）

参与仓库开发时需要 Node.js 22、pnpm 11 和 Task：

```sh
pnpm install
task dev:install:cli
fafa --version
```

`task dev:install:cli` 构建 CLI 并把 `apps/cli/dist/bin.js` 链接到 `~/.local/bin/fafa`。确保 `~/.local/bin` 已加入 `PATH`；卸载使用 `task dev:uninstall:cli`。不安装链接时，也可以在仓库中使用 `pnpm fafa`。

## Agent Skills

仓库在 `skills/` 目录提供两个 Agent Skill：

- `fafa`：负责通用文章发现、校验、主题/代码主题/图注配置、导出与公众号草稿工作流；
- `creating-fafa-themes`：负责创建、修订与审阅主题，并强制使用标准样稿实际查看日间/夜间、390 CSS px 与 760 CSS px PNG。

两个 Skill 均以本机 `fafa` CLI 作为执行层，使用前请先完成上方 `npm install -g @elonzh/fafa` 安装并确认 `fafa --version` 可用。

### 通过 `skills` CLI 安装（推荐）

使用开放的 Agent Skills CLI 从 GitHub 仓库直接安装（支持 Codex、Claude Code、Cursor 等常见 Agent）：

```sh
# 一次安装全部两个 Skill（全局）
npx skills add elonzh/fafa --global

# 或按需安装单个 Skill
npx skills add elonzh/fafa --skill fafa --global
npx skills add elonzh/fafa --skill creating-fafa-themes --global
```

常用附加参数：

- `--list`：安装前先列出仓库中可用的 Skill；
- `-a <agent>`（如 `-a codex`、`-a claude-code`）：只安装到指定 Agent；
- 省略 `--global` 时安装到当前项目的 Skill 目录。

### 手动安装

如果不使用 `npx skills`，可以直接克隆或下载仓库中的 `skills/fafa` 与 `skills/creating-fafa-themes` 目录，复制到对应 Agent 的 Skill 目录（常见全局路径为 `~/.agents/skills/`）：

```text
~/.agents/skills/fafa
~/.agents/skills/creating-fafa-themes
```

### 从源码链接（开发）

在仓库内运行 `task dev:install:skill` 会将两个 Skill 以符号链接方式安装到 `~/.agents/skills/`；卸载使用 `task dev:uninstall:skill`。`task dev:install` 和 `task dev:uninstall` 可以成组管理开发版 CLI 与两个 Skill。

## VS Code 扩展

GitHub Actions 会在四个平台上分别构建并原生验证 VSIX：

- `darwin-arm64`
- `darwin-x64`
- `win32-x64`
- `linux-x64`

在 VS Code 中运行“Extensions: Install from VSIX...”，选择对应平台的安装包。正式版本的权威下载源是 [GitHub Releases](https://github.com/elonzh/fafa/releases)；标签流水线成功后会同时提供四个平台 VSIX 与 `SHA256SUMS`。

从源码构建当前平台扩展：

```sh
pnpm install
task vscode:verify
```

产物位于 `release/fafa-vscode-<version>-<platform>-<arch>.vsix`。离线 `check` 与 `render` 不需要公众号账号或网络。

## Orca 插件

独立安装请参考 [Orca 插件](./orca)：先通过 `npm install -g @elonzh/fafa` 安装本机 CLI，再运行 `orca plugin install elonzh/orca-fafa --json`。
