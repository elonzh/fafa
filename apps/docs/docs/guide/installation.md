# 安装

## CLI 与内置 Web 工作台（npm）

日常使用直接通过 npm 全局安装（需要 **Node.js 22.12 或更高版本**，推荐 Node.js 22 最新维护版）：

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

# 若曾安装用户级常驻服务，卸载 npm 包前请先卸载服务
fafa service uninstall
npm uninstall -g @elonzh/fafa
```

### 从源码运行（开发）

参与仓库开发时需要 Node.js 22.13+、pnpm 11 和 Task：

```sh
pnpm install
task dev:install:cli
fafa --version
```

`task dev:install:cli` 会通过统一的拓扑构建任务构建 CLI 与内置 Web 工作台静态产物，并把 `apps/cli/dist/bin.js` 链接到 `~/.local/bin/fafa`（若目标路径已存在指向其他位置的链接或文件会拒绝覆盖）。确保 `~/.local/bin` 已加入 `PATH`；卸载使用 `task dev:uninstall:cli`。不安装链接时，可在执行 `task cli:build` 后使用 `pnpm fafa`。

## 用户目录（`<FAFA_HOME>`）

FaFa 将跨项目的账号凭据、内容库登记表、Token 缓存与受控浏览器运行时保存在用户级目录，不写入项目 Git 仓库。解析优先级如下：

1. 全局参数 `--home <path>`
2. 环境变量 `FAFA_HOME`
3. 平台默认路径：
   - **macOS**：`~/Library/Application Support/fafa`
   - **Linux / Windows**：`~/.config/fafa`

## 本地常驻 Web 工作台

安装 `@elonzh/fafa` 后即可启用用户级后台常驻服务（默认监听 `http://127.0.0.1:47890`）：

```sh
fafa service install
fafa ui
```

详细用法、用户登录自启机制、多内容库管理、PWA 独立窗口与外部编辑器实时监听见[本地常驻 Web 工作台](./web-workbench)。

## Agent Skills（可选）

`@elonzh/fafa` npm 包仅包含 CLI 与 Web 工作台，不包含 Agent Skills。仓库在 `skills/` 目录独立提供两个 Agent Skill：

- `fafa`：负责通用文章发现、校验、主题/代码主题/图注配置、导出与公众号草稿工作流；
- `creating-fafa-themes`：负责创建、修订与审阅主题，并强制使用标准样稿及可用真实文章查看日间/夜间、390/760 CSS px 四象限 PNG。

两个 Skill 均以本机 `fafa` CLI 作为执行层，使用前请先完成上方 `@elonzh/fafa` 安装并确认 `fafa --version` 可用。

### 通过 `skills` CLI 安装（推荐）

使用开放的 Agent Skills CLI 从 GitHub 仓库直接安装（支持 Codex、Claude Code、Cursor 等常见 Agent；注意第三方 `skills` CLI 自身通常需要较新的 Node.js 22 版本）：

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
