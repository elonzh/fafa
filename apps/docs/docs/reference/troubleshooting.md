# 故障排查

## 找不到文章

- 确认 Markdown 位于任一 `contentDirs` 内并具有非空 `title` front matter（自动发现会跳过 `.` 开头的隐藏路径）。
- 检查项目根 `.gitignore`；被忽略文件不会自动出现在文章树中，但只要位于 `contentDirs` 内仍可显式指定。
- `contentDirs` 不能缺失目录、越界、重复或互相嵌套。

## 图片、主题或嵌入失败

- 本地素材和自定义 `.css` 主题必须在项目根目录内（包含符号链接真实路径检查），远程图片必须是公开可访问的 HTTPS（禁止内网/回环等私有网段）。
- 检查文件名大小写、Obsidian wikilink 目标和块 ID。
- 原始 HTML、危险 URL 和不兼容微信的 CSS（任意 `url()`、`@import`、`@media`、`position: fixed|absolute|sticky`、`display: grid` 等）会被校验拒绝。
- 源文稿既未声明 `cover` 且正文与生成图中也没有图片时，校验会提示缺少封面。

## 代码高亮或图表异常

Shiki 使用 Oniguruma/WASM；若升级依赖后出现 `Invalid flags`，确认没有切回 JavaScript 正则引擎。Mermaid 与 LaTeX 在构建期应转为静态 PNG；若最终 HTML 仍含 `<script>`、`<svg>` 或公式源码，应立即停止投递并排查渲染构建。

## 微信接口与草稿投递失败

- 先运行 `fafa account probe <id>` 验证 `access_token` 获取、IP 白名单与草稿列表读取权限（注意：`probe` 只测读接口，不能提前证明草稿写入或素材上传权限）。
- 正文图片（含 Mermaid、LaTeX 与小程序卡片封面）通过 `/cgi-bin/media/uploadimg` 上传，仅封面使用永久素材接口。
- `draft push --dry-run` 不调用微信接口；真实写入前必须通过明确确认或 `--confirm-hash <buildHash>`。若投递中途失败，已成功上传的图片会缓存复用，但未完成的草稿写入绝不会被当作成功回执写入，且系统会加锁阻止并发重复创建草稿。

## 本地 Web 工作台与打包问题

- 使用 `fafa service status` 与 `fafa service logs` 排查后台常驻服务状态与日志；服务运行后，本机任意浏览器均可直接打开 `http://127.0.0.1:47890`。
- 若需要脚本或终端仅输出直达 URL，请使用 `fafa ui . --print-url`（不要使用 `--no-open`，后者只禁用弹浏览器且未运行时会在前台阻塞）。
- 单包 `@elonzh/fafa`（含内置 Web 工作台静态产物）使用 `task cli:verify` 离线验证。
