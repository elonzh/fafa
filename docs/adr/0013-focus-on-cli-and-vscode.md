---
status: accepted
---

# 只维护 CLI 与 VS Code 扩展

FaFa 停止维护 Electron 桌面端，并删除桌面应用、捆绑 CLI、macOS 签名公证与 DMG/ZIP 发行链路。CLI 继续提供脚本化和自动化入口，VS Code 扩展承担图形化编辑、预览、诊断和草稿操作；二者复用 `packages/application` 与同一份配置、凭据和本地状态。

该决策用更少的入口覆盖终端与编辑器两种主要使用场景，避免重复维护窗口界面、文件观察、原生打包和平台签名能力。GitHub Release 只交付四个平台的 VSIX 与校验和；CLI 在当前开发阶段从源码构建和安装。
