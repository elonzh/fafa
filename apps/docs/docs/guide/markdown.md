# Markdown 与富内容

FaFa 支持普通 Markdown 与 GFM：标题、段落、强调、删除线、行内与引用式链接/图片、引用、有序/无序列表（保留起始序号）、任务列表（保留勾选状态 `☑` / `☐`）、表格（保留列对齐）、分隔线、行内代码和围栏代码。原始 HTML 会被拒绝，以避免不安全或微信不兼容的输出。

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

本地图片必须位于项目内，也可使用 HTTPS 远程图片（引用远程图时会在构建阶段下载并受安全网段与体积限制保护）。`imageCaption` 支持 `title-first`、`alt-first`、`title-only`、`alt-only`、`filename` 和 `none`。例如：

```md
![替代文字](./assets/diagram.png "显示标题")
```

正文图片（含 Mermaid、LaTeX 与小程序卡片封面）使用微信图文图片 API（`/cgi-bin/media/uploadimg`），不写入永久素材库；只有草稿封面使用永久素材接口。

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

小程序卡片字段说明：

| 字段          | 必填   | 说明                                                                             |
| ------------- | ------ | -------------------------------------------------------------------------------- |
| `ref`         | 二选一 | 引用 `fafa.config.yaml` 中 `miniprograms` 已注册的别名                           |
| `appId`       | 二选一 | 直接内联小程序 `AppID`（未填 `ref` 时必填；与 `ref` 同时出现时以显式字段覆盖）   |
| `title`       | 是     | 非空卡片标题                                                                     |
| `image`       | 是     | 卡片封面图（项目内路径或 HTTPS；微信推荐 **5:4** 比例如 `1080×864`，偏离会预警） |
| `path`        | 否     | 页面路径（可覆写别名默认路径；若仅写 `?query` 则拼接到别名默认路径后）           |
| `nickname`    | 否     | 小程序展示名称（可覆写别名配置）                                                 |
| `serviceType` | 否     | 版本类型：`0` 正式版（默认）、`1` 开发版、`2` 体验版                             |

本地预览与离线 HTML / PDF / PNG 导出不会真正拉起微信小程序，而是渲染为静态占位卡片或链接标记（文字/图片链接若在别名中配置了 `fallbackUrl`，本地预览保留该 HTTPS 降级链接；卡片不使用 `fallbackUrl`）。投递微信草稿箱时再输出微信专用 `<mp-common-miniprogram>` 与 `data-miniprogram-*` 标签。
