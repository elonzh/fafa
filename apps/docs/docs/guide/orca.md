# Orca 插件

FaFa Orca 插件（`apps/orca`）复用共享应用层 `packages/application`，把内容库发现、文章校验、微信排版预览、文档导出和草稿箱投递带入 Orca 右侧边栏、命令面板与状态栏。

## 工作区边界与权限

插件只扫描 Orca 当前管理的本地工作区根目录中的 `fafa.config.yaml`，不维护独立的最近内容库列表，也不递归扫描嵌套目录或远端 SSH 工作区。

由于插件需要在 Node Worker 中直接执行 FaFa 构建、素材处理和本地文件读写，插件使用 `trusted-worker` 执行档位并声明以下最小权限：

- `workspace:read`：读取聚焦工作区与本地工作区路径，以发现 `fafa.config.yaml`。
- `workspace:write`：在 Orca 编辑器中打开文章 Markdown 或 `fafa.config.yaml`。
- `notifications:show`：展示初始化、浏览器安装和草稿推送结果通知。
- `storage:own`：保存当前选中的内容库、文章和项目目标账号。
- `settings:own`：读取 Orca 设置页中的 FaFa 插件配置（`home`、`browserPath`、`operationLimit`、`autoRefreshPreview`）。

## 侧边栏与预览

插件提供两个面板：

1. **FaFa（主控制面板）**：使用 Orca 原生组件界面，包含「文章」「账号」「记录」三个标签页，支持初始化内容库、检索文章、打开源文稿、执行离线校验、修改工作区默认配置与文章 front matter 覆盖、导出 HTML/PDF/PNG（含浏览器缺失时的一键安装恢复），以及管理微信公众号账号和查看操作历史。
2. **FaFa Preview（微信排版预览面板）**：使用离线沙盒 HTML 面板渲染 `build.previewHtml`（图片、Mermaid 与 LaTeX 均内联为 data URL，无需外网），支持 760px 桌面 / 390px 手机宽度切换、日间/夜间外层阅读画布诊断、主题与图注切换、带当前外观参数的导出，以及草稿预检与确认推送。

夜间诊断模式只切换外层画布与控件外观，正文容器保持浅色，不覆盖文章主题颜色，也不反色图片、Mermaid 或 LaTeX 静态图；宽度和显示模式仅作用于当前预览会话，不会写回 front matter、项目配置或最终微信 HTML。

## 草稿箱安全边界

与 CLI 和 VS Code 扩展一致，Orca 插件的远端终点始终只是微信公众号草稿箱，不提供任何正式发布命令。推送真实草稿前必须先执行无副作用预检（`Preflight Draft`），并在确认卡片中核对账号、动作、素材上传数与构建哈希后显式确认；若源文稿或素材在预检后发生变化，Worker 会以 `STALE_BUILD` 拒绝写入。

## 安装与加载

### 从 GitHub / Orca Marketplace 安装

公开插件仓库为 [`elonzh/orca-fafa`](https://github.com/elonzh/orca-fafa)（已配置 `orca-plugin` topic 以供 Orca 插件目录索引）：

```sh
orca plugin install elonzh/orca-fafa --json
```

独立安装版在脱离当前 monorepo 时会自动通过本机 `fafa` CLI（JSON 协议，按 `cliPath` 设置 -> `~/.local/bin/fafa` -> `PATH` 顺序发现）复用同一套共享应用层。生产环境推荐先通过 `npm install -g @elonzh/fafa` 安装 CLI。

### 本地构建、验证与开发模式加载

在仓库根目录执行：

```sh
task orca:build
task orca:verify
```

`task orca:verify` 会依次构建插件、校验 `plugin/dist/worker.mjs` 无外部静态依赖，并运行 `orca plugin validate`、`orca plugin inspect`、`orca plugin check` 与 `orca plugin test`。

如需加载本地开发版到本机 Orca 桌面端：

```sh
orca plugin inspect apps/orca/plugin --json
orca plugin dev load apps/orca/plugin --json
```

首次加载时 Orca 会列出完整权限摘要与审批指纹；确认权限后按提示附带 `--approve <fingerprint>` 即可启用。如需导出独立的 Marketplace 发布目录，可执行 `task orca:stage`。
