# 主题与图注

## CSS 主题

内置主题为 `default`、`minimal`、`warm`、`tech`、`elegant`、`green` 和 `official`。运行 `fafa options`（或 `fafa --json options`）可一次性查看全部内置主题、Shiki 代码主题与图片图注选项，然后在 `fafa.config.yaml` 的 `defaults` 或文章 front matter 中直接编辑：

```yaml
# fafa.config.yaml（项目默认）
defaults:
  theme: official # 或项目内 CSS 相对路径，例如 themes/brand.css
  codeTheme: github-dark
  imageCaption: title-first
```

`official`（公文红）以近黑正文、居中标题和克制的深红规则线营造正式感，适合通知、报告、政策解读和机构文章。三级标题保留深红左线，引用改用无左侧装饰线的浅灰面板，粗体同时使用字重与深红强调，避免连续区块互相干扰。它不是党政机关公文格式标准模板，不会自动生成红头、发文字号、版记或页码。

自定义 CSS 必须位于项目内。构建阶段会解析级联和 CSS 自定义属性，把结果全内联到 HTML，再移除临时 class。`@import`、外部 `url()`、媒体查询、字体或动画 at-rule、固定定位和 Grid 会被拒绝。

### 创建与视觉验证

安装 `creating-fafa-themes` Agent Skill（生产用户用 `npx skills`，源码开发用 `task` 符号链接）：

```sh
npx skills add elonzh/fafa --skill creating-fafa-themes --global
# 或在克隆源码仓库后执行：
task dev:install:skill
```

它为内置主题和项目 CSS 主题创建隔离的标准样稿，覆盖长短段落、标题、引用、列表、表格、代码、图片、Mermaid 与 LaTeX。内置主题完成前必须生成并实际查看日间/夜间、390/760 CSS px 四象限 PNG；修改共享 `base.css` 时必须重新审阅全部内置主题。CSS 校验、单元测试或 HTML 渲染不能替代视觉检查。

PNG 导出复用 FaFa 的浏览器运行时规则：显式浏览器路径、受管理运行时或系统 Chrome/Edge channel。Skill 不捆绑也不自动下载 Chromium；没有可用浏览器时只可报告 HTML 结果，并把视觉验收标记为未完成。

## Shiki 代码主题

代码高亮使用 Oniguruma/WASM 正则引擎，确保不同运行时下保持一致行为。全部可用主题 ID 可通过 `fafa options` 查看；项目默认值写入 `fafa.config.yaml` 的 `defaults.codeTheme`，单篇文章在 front matter 使用 `codeTheme` 覆盖。

## 图片图注

`imageCaption` 可选 `title-first`、`alt-first`、`title-only`、`alt-only`、`filename` 或 `none`（同样可在 `fafa options` 中查看说明）。项目默认值写入 `defaults.imageCaption`，单篇文章在 front matter 使用 `imageCaption` 覆盖；图注由共享渲染层产生，所有入口结果一致。
