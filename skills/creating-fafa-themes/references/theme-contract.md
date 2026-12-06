# FaFa 主题契约

## 权威来源与集成边界

- 内置主题的权威 CSS 位于 `packages/renderer-wechat/themes/<id>.css`；`base.css` 提供共同结构与安全默认值。
- 项目主题必须位于项目目录内，通过 `defaults.theme` 或文章 `theme` front matter 引用。
- CLI、本地 Web 工作台和 Agent Skills 必须复用共享渲染层，不得分别拼接样式、图注、代码高亮、Mermaid 或 LaTeX HTML。
- Markdown、front matter 和本地素材是内容权威来源。不得为了修复主题而添加空段落、原始 HTML、临时 class 或改写正文结构。

## 稳定选择器

优先只覆盖共享渲染器公开的结构类：

| 结构         | 选择器                                                                                       |
| ------------ | -------------------------------------------------------------------------------------------- |
| 文章与段落   | `.fafa-article`、`.fafa-paragraph`                                                           |
| 标题         | `.fafa-heading`、`.fafa-heading-1` 至 `.fafa-heading-6`                                      |
| 强调与链接   | `.fafa-strong`、`.fafa-emphasis`、`.fafa-delete`、`.fafa-link`                               |
| 引用         | `.fafa-quote`                                                                                |
| 代码         | `.fafa-code-block`、`.fafa-code-language`、`.fafa-code-line`、`.fafa-inline-code`            |
| 列表         | `.fafa-list`、`.fafa-list-item`                                                              |
| 图片与图注   | `.fafa-image`、`.fafa-image-figure`、`.fafa-image-caption`                                   |
| 图表与公式   | `.fafa-diagram`、`.fafa-math`、`.fafa-math-inline`、`.fafa-math-block`、`.fafa-math-display` |
| 分隔线与表格 | `.fafa-divider`、`.fafa-table`、`.fafa-table-cell`                                           |

主题会经过级联解析、变量实体化和全内联，最终微信公众号 HTML 不保留这些临时 class。不要依赖 Webview 外壳、悬浮菜单或运行时脚本。

## 微信兼容限制

禁止使用外部 `url()`、`@import`、媒体查询、字体和动画 at-rule、固定定位与 CSS Grid。不要依赖 hover、复杂选择器状态或浏览器运行时变量表达式。让现有主题校验器报告不兼容声明，不要绕过或复制校验规则。

## 排版审阅标准

- 390px：正文不因过大字距、两字缩进或多重内边距而明显降低每行容量；长标题不形成狭窄竖条；引用、列表和表格不横向溢出。
- 760px：正文行长仍可读，层级间距不过松，图片区与代码区不会漂浮在过量留白中。
- 日间/夜间、390px/760px 四象限必须使用同一篇标准样稿；夜间使用深色外层画布和浅色内容面，不得覆盖文章颜色或反色图片、Mermaid 和 LaTeX。
- H2 与 H3 必须有清晰但克制的层级差；连续 H3 不应产生重复装饰噪音。
- 正文、引用、列表、表格单元格和图注要分别检查缩进继承，避免通用段落规则误伤嵌套结构。
- 中文宋体类主题尤其检查行高、字距、首行缩进和长数字/英文混排；不能只在短示例上判断。
- Mermaid、LaTeX、图片和 Shiki 代码块必须以真实静态输出检查清晰度、背景和边距。
- 修改 `base.css` 会影响全部内置主题，必须重新生成并实际查看全部内置主题的四象限截图；不能只抽查一个主题。

## 内置主题完成清单

新增或修改内置主题时至少检查：

1. `packages/renderer-wechat/themes/<id>.css` 与主题注册元数据；
2. `packages/renderer-wechat/src/__tests__/` 中的主题加载、内联和安全测试；
3. CLI 与本地 Web 工作台可选择的稳定主题 ID；
4. `apps/docs` 中英文主题文档；
5. `task cli:verify` 复制和打包后的主题资源；
6. 标准样稿以及用户提供的真实文章的日间/夜间、390px/760px 最终 PNG。

如果没有可用浏览器，只能完成 CSS、构建和 HTML 阶段；视觉验收保持未完成，不得降级为“已验证”。
