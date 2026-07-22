# 安装

## 桌面应用

从 [GitHub Releases](https://github.com/elonzh/fafa/releases/latest) 下载与 Mac 架构对应的 DMG 或 ZIP。正式发行物同时提供 `arm64` 与 `x64`，并经过 Developer ID 签名和 Apple 公证；可用同一 Release 中的 `SHA256SUMS` 校验下载。

`FaFa.app` 自带 GUI 和 CLI。内置 CLI 位于应用资源目录，桌面端与命令行共享同一配置、主题和渲染实现。

## VS Code 扩展

下载与当前 VS Code 平台匹配的 VSIX：

- `darwin-arm64`
- `darwin-x64`
- `win32-x64`
- `linux-x64`

在 VS Code 中运行“Extensions: Install from VSIX...”，选择下载文件。配置 `VSCE_PAT` 的正式版本也会同步到 VS Code Marketplace，但 GitHub Release 始终是权威下载源。

## 从源码运行

```sh
pnpm install
pnpm check
task dev:install
```

`task dev:install` 把开发版 CLI 链接到 `~/.local/bin/fafa`，并把 Codex Skill 链接到 `~/.agents/skills/fafa`。卸载使用 `task dev:uninstall`。离线 `check` 与 `render` 不需要公众号账号或网络。
