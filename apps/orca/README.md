# 发发 FaFa Orca 插件

发发（FaFa）的 Orca 插件入口（`@fafa/orca`），复用共享应用层 `@fafa/application`（在 Orca 签名桌面端与独立安装时自动通过 `fafa` CLI JSON 协议调用同一应用层）。

## 主要功能

- **工作区内容库发现**：自动发现 Orca 本地工作区根目录中的 `fafa.config.yaml`，支持一键初始化内容库。
- **发发侧边栏面板（`dist/workspace.mjs`，Orca 原生组件）**：
  - **文章**：搜索筛选、在编辑器中打开、离线校验诊断、工作区默认排版与单篇 front matter 覆盖（内置主题、自定义 CSS、Shiki 代码主题、图片图注）
  - **导出**：HTML / PDF / PNG 导出（支持日间/夜间外层阅读画布与缺失浏览器一键安装恢复）
  - **微信公众号草稿箱**：先无副作用预检，核对构建哈希并明确确认后再写入草稿箱，绝不执行正式发布
  - **账号与记录**：管理公众号账号（新增/编辑/选择/探测/删除）与查看本地操作历史
- **发发微信预览面板（`panels/preview.html`）**：
  - 离线渲染微信公众号 HTML（图片、Mermaid、LaTeX 全部内联为 data URL）
  - 支持桌面（760px）/ 手机（390px）宽度切换与日间/夜间外层画布诊断，不覆盖文章主题颜色或反色图片
  - 支持直接导出（`files.saveAs` 或默认文件名）与预检确认推送草稿
- **命令、状态栏与双语界面**：默认简体中文（`zh-CN`），并完整支持英文（`en`）。

## 构建与验证

```sh
task orca:build
task orca:verify
task orca:stage
```

## 从 GitHub / Orca Marketplace 安装

```sh
orca plugin install elonzh/orca-fafa --json
```

或本地开发加载：

```sh
orca plugin inspect apps/orca/plugin --json
orca plugin dev load apps/orca/plugin --json
```

主仓库地址：<https://github.com/elonzh/fafa>
