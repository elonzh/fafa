# 故障排查

## 找不到文章

- 确认 Markdown 位于任一 `contentDirs` 内并具有非空 `title` front matter。
- 检查项目根 `.gitignore`；被忽略文件不会自动出现在树中，但可以显式指定。
- `contentDirs` 不能缺失目录、越界、重复或互相嵌套。

## 图片或嵌入失败

- 本地素材必须在项目内，远程素材必须是 HTTPS。
- 检查文件名大小写、Obsidian wikilink 目标和块 ID。
- 原始 HTML、外部 CSS 资源和危险 URL 会被安全校验拒绝。

## 代码高亮或图表异常

Shiki 使用 Oniguruma/WASM；若升级依赖后出现 `Invalid flags`，确认没有切回 JavaScript 正则引擎。Mermaid 与 LaTeX 应输出静态 PNG；若最终 HTML 仍含 `<script>`、`<svg>` 或源码，停止投递并运行 `pnpm check`。

## 微信接口失败

先运行 `fafa account probe <id>` 验证 Token、接口权限和 IP 白名单。正文图片通过 `/cgi-bin/media/uploadimg`，封面才使用永久素材接口。`draft push --dry-run` 是无副作用预检；真实写入失败不会被当作成功缓存。

## 打包问题

桌面端使用 `task desktop:verify`，VSIX 使用 `task vscode:verify`。原生 Sharp 必须与目标平台一致；正式 macOS Release 还必须通过签名和公证校验。
