# Markdown 与富内容

FaFa 支持普通 Markdown 与 GFM：标题、段落、强调、删除线、链接、引用、有序/无序列表、任务列表、表格、分隔线、图片、行内代码和围栏代码。原始 HTML 会被拒绝，以避免不安全或微信不兼容的输出。

## 代码高亮

围栏代码使用语言标识：

````md
```ts
const draft = await fafa.build(article);
```
````

Shiki 在构建期生成全内联颜色，不在预览或微信正文加载运行时脚本。项目 `defaults.codeTheme` 提供默认值，文章 `codeTheme` front matter 可覆盖。

## Mermaid

````md
```mermaid
flowchart LR
  SOURCE[Markdown] --> CHECK[预检]
  CHECK --> DRAFT[草稿箱]
```
````

Mermaid 在构建期转成静态 PNG，CSS 变量与 `color-mix()` 会先实体化。最终 HTML 不保留 SVG、图表源码或 Mermaid 脚本，生成图片进入普通素材哈希与正文图片上传流程。

## LaTeX

行内公式使用 `$E = mc^2$`，块公式使用：

```md
$$
\int_0^1 x^2\,dx = \frac{1}{3}
$$
```

LaTeX 通过受限 MathJax 组件转换为静态 PNG，不加载外部字体、链接或运行时扩展。最终微信 HTML 不包含 MathJax 脚本、LaTeX 源码或内嵌 SVG。

## 图片与图注

本地图片必须位于项目内，也可使用 HTTPS 远程图片。`imageCaption` 支持 `title-first`、`alt-first`、`title-only`、`alt-only`、`filename` 和 `none`。例如：

```md
![替代文字](./assets/diagram.png "显示标题")
```

正文图片使用微信图文图片 API，不写入永久素材库；只有草稿封面使用永久素材接口。

## 微信小程序

目标小程序必须先在微信公众平台后台与当前公众号完成关联。FaFa 支持在 Markdown 中使用声明式语法嵌入小程序，无需手写原始 HTML，同时支持通过 `fafa.config.yaml` 中的 `miniprograms` 注册别名。

### 文字链接跳转

使用 `miniprogram://` 链接协议，目标可以是项目配置中的别名或直接填写小程序 `AppID`：

```md
点击 [打开示例商店](miniprogram://shop/pages/product/detail?id=42) 或 [直达首页](miniprogram://wx1234567890abcdef/pages/index/index "示例商店")。
```

### 图片跳转

在标准 Markdown 图片外层包裹 `miniprogram://` 链接：

```md
[![活动海报](./assets/poster.png)](miniprogram://shop/pages/promo/index)
```

### 小程序卡片

使用 `miniprogram` 围栏块（YAML 字段，也兼容 `wechat-miniprogram`）：

````md
```miniprogram
ref: shop
title: 精选好物，点击直达
path: pages/product/detail?id=42
image: ./assets/card-cover.png
```
````

也可省略 `ref` 直接内联 `appId`、`nickname` 与 `serviceType`（`0` 正式版、`1` 开发版、`2` 体验版）。卡片 `image` 走普通正文图片素材哈希与 `/cgi-bin/media/uploadimg` 上传流程，微信官方推荐 **5:4** 比例（如 `1080×864`），偏离时会给出预警提示。

本地预览与离线 HTML / PDF / PNG 导出会渲染为静态占位卡片与标记；投递微信草稿箱时再输出微信专用 `<mp-common-miniprogram>` 与 `data-miniprogram-*` 标签。
