---
status: superseded by ADR-0013
---

# 将 CLI 随桌面应用统一分发

FaFa 的 macOS 发行版只交付一个 `FaFa.app`，不再要求用户另外安装 Node.js 或一份独立 CLI 运行时。桌面入口和 CLI 入口一起构建进应用 ASAR；双击应用时进入 Electron GUI，应用内的 `fafa` 启动器设置 `ELECTRON_RUN_AS_NODE` 后，使用同一个 `Contents/MacOS/FaFa` 可执行文件运行 CLI。GUI 和 CLI 仍直接调用共享应用服务，不通过 shell 文本协议互相调用。

这个选择保留 Electron 的 `runAsNode` fuse，以换取像 VS Code 一样由一个应用包同时提供桌面和终端入口。启动器只执行固定的 ASAR CLI 入口、清除可注入 Node 启动行为的环境变量，并从应用资源目录加载预置主题；原生 Sharp 依赖从 ASAR 解包。关闭 `runAsNode` fuse 会直接破坏内置 CLI，因此不能作为独立的加固步骤执行。

本地开发包使用临时签名。公开发行时，整个应用包及 DMG/ZIP 必须按 macOS 要求完成 Developer ID 签名和公证；签名证书与公证凭据属于发布环境，不进入仓库。
