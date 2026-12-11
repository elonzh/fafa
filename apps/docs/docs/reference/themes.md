# 主题与图注

## CSS 主题

内置主题为 `default`、`minimal`、`warm`、`tech`、`elegant`、`green` 和 `official`。运行 `fafa options`（或 `fafa --json options`）可查看全部内置主题、支持的 Shiki 代码主题与图片图注模式，然后在 `fafa.config.yaml` 的 `defaults` 或文章 front matter 中直接编辑：

```yaml
# fafa.config.yaml（项目默认）
defaults:
  theme: official # 或项目内 CSS 相对路径，例如 themes/brand.css
  codeTheme: github-dark
  imageCaption: title-first
```

### 使用项目自定义 CSS（示例）

仓库示例 `examples/getting-started/themes/brand.css` 演示了项目自定义 CSS 主题。将 `fafa.config.yaml` 中的 `defaults.theme` 设为 `themes/brand.css`，或在单篇文章 front matter 写入 `theme: themes/brand.css` 即可生效（注意：文章 front matter 中的 `theme` 优先级高于项目默认 `defaults.theme`）：

```sh
fafa --project examples/getting-started check content/hello-fafa.md
```

`official`（公文红）以近黑正文、居中标题和克制的深红规则线营造正式感，适合通知、报告、政策解读和机构文章。三级标题保留深红左线，引用改用无左侧装饰线的浅灰面板，粗体同时使用字重与深红强调，避免连续区块互相干扰。它不是党政机关公文格式标准模板，不会自动生成红头、发文字号、版记或页码。

### 自定义 CSS 兼容边界

自定义 CSS 必须是位于项目目录内的 `.css` 文件（含符号链接真实路径校验），单文件大小上限 **256 KiB**。构建阶段会解析级联和 CSS 自定义属性，把结果全内联到 HTML 并移除临时 class。以下微信不兼容或高风险语法会被拒绝：

- 任意 `url(...)`（不仅限于外部链接）；
- `@import`、`@media`、`@font-face`、`@keyframes`、`@supports`、`@container`、`@layer`；
- `position: fixed`、`position: absolute`、`position: sticky`；
- `display: grid`、`display: inline-grid`。

### 创建与视觉验证

安装 `creating-fafa-themes` Agent Skill（日常用户用 `npx skills`，源码开发用 `task` 符号链接）：

```sh
npx skills add elonzh/fafa --skill creating-fafa-themes --global
# 或在克隆源码仓库后执行：
task dev:install:skill
```

它为内置主题和项目 CSS 主题使用标准样稿（覆盖长短段落、标题、引用、列表、表格、代码、图片、Mermaid 与 LaTeX）及可用真实文章完成验收。无论是内置主题还是项目自定义 CSS 主题，都必须通过真实导出路径生成并实际查看 **日间/夜间、390/760 CSS px** 四象限 PNG；修改共享 `base.css` 时必须重新审阅全部 7 套内置主题。CSS 校验、单元测试或 HTML 渲染不能替代视觉检查。

PNG 导出复用 FaFa 的浏览器运行时规则：显式浏览器路径、受管理运行时或系统 Chrome/Edge channel。Skill 不捆绑也不自动下载 Chromium；没有可用浏览器时只可报告 HTML 结果，并把视觉验收标记为未完成。

## Shiki 代码主题

代码高亮使用 Oniguruma/WASM 正则引擎，确保不同运行时下保持一致行为。FaFa 注册并支持 **8 套 Shiki 代码主题**，可通过 `fafa options` 查看完整列表；项目默认值写入 `fafa.config.yaml` 的 `defaults.codeTheme`，单篇文章在 front matter 使用 `codeTheme` 覆盖。

## 图片图注

`imageCaption` 可选 `title-first`、`alt-first`、`title-only`、`alt-only`、`filename` 或 `none`（同样可在 `fafa options` 中查看说明）。项目默认值写入 `defaults.imageCaption`，单篇文章在 front matter 使用 `imageCaption` 覆盖；图注由共享渲染层产生，所有入口结果一致。
