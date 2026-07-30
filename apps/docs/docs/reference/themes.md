# 主题与图注

## CSS 主题

内置主题为 `default`、`minimal`、`warm`、`tech`、`elegant`、`green` 和 `official`：

```sh
fafa theme list
fafa --project . theme set --preset official
fafa --project . theme set --file themes/brand.css
```

`official`（公文红）以近黑正文、居中标题和克制的深红规则线营造正式感，适合通知、报告、政策解读和机构文章。它不是党政机关公文格式标准模板，不会自动生成红头、发文字号、版记或页码。

自定义 CSS 必须位于项目内。构建阶段会解析级联和 CSS 自定义属性，把结果全内联到 HTML，再移除临时 class。`@import`、外部 `url()`、媒体查询、字体或动画 at-rule、固定定位和 Grid 会被拒绝。

## Shiki 代码主题

```sh
fafa code-theme list
fafa --project . code-theme set --preset github-dark
```

代码高亮使用 Oniguruma/WASM 正则引擎，避免 VS Code 扩展宿主中其它扩展修改 JavaScript 正则全局状态。项目默认值写入 `defaults.codeTheme`，文章可用 `codeTheme` 覆盖。

## 图片图注

```sh
fafa image-caption list
fafa --project . image-caption set --mode title-first
```

`imageCaption` 可选 `title-first`、`alt-first`、`title-only`、`alt-only`、`filename` 或 `none`。图注由共享渲染层产生，所有入口结果一致。
