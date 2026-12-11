# FaFa 开发约定

仅记录无法直接从代码或配置推导的产品红线、非显式技术陷阱与验收门禁。架构全貌见 `docs/architecture.md`。

## 产品红线

- **源内容唯一权威**：Markdown、front matter、共享片段与本地素材是唯一权威来源，绝不以平台 HTML 反向覆盖源文件；预览视图状态（宽度、日间/夜间）、一次性导出参数与界面语言不得写入文章、项目配置或微信最终 HTML。
- **远端仅限草稿箱**：绝不增加正式发布接口、`publish` 命令或绕过人工审核的入口；真实草稿写入必须经过共享应用层的无副作用预检与明确确认门禁。
- **单包边界与克制范围**：产品收敛为单一 npm 包 `@elonzh/fafa`（CLI + 内置本地 Web 工作台）及配套 Agent Skills；本地 Web 工作台不重造 Markdown 正文编辑器；绝不重新引入 Electron、桌面应用、VS Code 扩展、Orca 插件或 CNB 配置。
- **安全与隔离底线**：本地 Web 服务仅监听 `127.0.0.1`、不输出跨站 CORS、免本机解锁且任何读接口不得返回 `appSecret` 明文；内容库数据按 `libraryId` 隔离，多库列表与凭据只写用户目录，绝不污染项目 Git。

## 非显式技术约束

- **微信素材接口分离**：正文图片（含普通配图、Mermaid、LaTeX 与小程序卡片封面）必须走 `/cgi-bin/media/uploadimg`，不得为统一接口写入永久素材库（仅草稿封面可用永久素材）。
- **微信 HTML 静态洁净**：最终微信 HTML 绝不包含 `<script>`、外部样式、内嵌 `<svg>`、原始 HTML 或 LaTeX 源码；不得为小程序或富内容放开原始 HTML；夜间模式只改变外层阅读画布，绝不覆盖文章颜色或反色静态图。
- **Shiki 引擎锁定**：必须使用 Oniguruma/WASM 正则引擎，不得切回依赖 ES2024 `RegExp v` 标志的 JavaScript 引擎。
- **受控浏览器运行时**：绝不捆绑或自动下载 Chromium；所有 Chromium 启动与探测必须显式设置 `chromiumSandbox: true`；下载只能由用户触发，且不得修改父进程全局 `PLAYWRIGHT_BROWSERS_PATH`。
- **文档站隐蔽限制**：`apps/docs` 是唯一公开文档源，其 `package.json` 不得声明 `"type": "module"`（否则 Docusaurus 生成的 CommonJS registry 无法完成服务端构建）；`docs/architecture.md` 是唯一架构文档且不得被公开站点发布；面向用户的功能或配置变化必须同步更新中英文公开文档。
- **发布策略**：不自动改版本、不维护 `CHANGELOG.md`、不引入 Release Please；由维护者推送匹配根版本的 `v<version>` 标签触发发布。CI 与默认测试严禁接触真实公众号或发布凭据。

## 验收与开发门禁

- **主题视觉验收**：新建、修改或评审文章主题必须使用 `creating-fafa-themes` Skill 工作流，实际查看标准样稿与可用真实文章的日间/夜间、390px/760px 最终 PNG；修改 `base.css` 时必须重检全部内置主题。CSS 校验、单测或 HTML 输出不能替代视觉验收，无浏览器时必须明确标记视觉验证未完成。
- **跨平台路径与洁净构建**：URL/路径转换统一使用 `node:path`、`node:url`、`URL`、`pathToFileURL`，禁止手写正则拆解或把文件系统绝对路径直接传给 ESM 加载器；全新 checkout 下不得依赖本地残留 `dist/` 或 `out/`。
- **维护本文件**：仅在出现新的长期红线、隐藏陷阱或外部流程约束时更新本文件；可由代码、脚本、测试或配置文件直接体现的细节不要写入。
