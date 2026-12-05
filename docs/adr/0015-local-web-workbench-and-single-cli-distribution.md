---
status: accepted
---

# 收敛为单一 CLI 与本机常驻 Web 工作台

FaFa 停止维护 VS Code 扩展（`apps/vscode`）与 Orca 插件（`apps/orca`），正式收敛为单一发行包 `@elonzh/fafa`（CLI + 本机常驻多内容库 Web 工作台）以及配套的 Agent Skills。

## 背景

FaFa 的核心职责是围绕本地 Markdown 与素材完成微信排版预览、样式调整、离线校验、HTML/PDF/PNG 导出与微信公众号草稿箱投递，并不依赖特定 IDE 的 AST 或语言服务。维护多个宿主插件导致：

- Orca 插件受限于窄右侧栏和互斥标签页，且签名 Electron 宿主无法直接加载原生 `sharp`，被迫引入双后端与分片 IPC，造成跨项目串库、预览割裂与明显延迟。
- VS Code 扩展与 Orca 插件重复维护界面与本地化，并迫使 CI/Release 维护四平台原生 VSIX 构建矩阵。

## 决策

1. **单一软件入口与发行包**：`@elonzh/fafa` 同时提供命令行界面与内置本地 Web 工作台（默认监听 `127.0.0.1:47890`，支持 `fafa ui` 启动/直达与 `fafa service` 跨平台用户级开机自启）。
2. **多内容库清晰隔离**：在用户配置目录维护 `libraries.json` 注册表，各内容库拥有独立的运行时、热缓存与文件监听器；外部编辑器（Orca、VS Code、Obsidian、AI Agent）修改保存文件后通过 SSE 实时刷新预览。
3. **保留所有核心产品边界**：Markdown 与本地素材为唯一权威来源，远端终点仅限微信公众号草稿箱，写草稿前必先预检并校验构建哈希、取得明确确认；不重新引入 Electron 或桌面安装包签名公证链路。
4. **CI 与 Release 简化**：移除四平台 VSIX 流水线，专注验证 `pnpm check`、跨平台 `task cli:verify` 与 npm OIDC Trusted Publishing。
