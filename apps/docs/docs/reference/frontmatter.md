# Front matter

文章元信息位于 Markdown 顶部，描述文章本身，与公众号账号无关：

```yaml
---
id: my-article
title: 微信文章标题
author: 作者名
cover: ./my-article/cover.png
summary: 分享卡片摘要
sourceUrl: https://example.com/original
comments:
  open: false
  fansOnly: false
theme: default
codeTheme: github-light
imageCaption: alt-first
---
```

| 字段           | 规则                                                                                                                                    |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `id`           | 可选稳定文章 ID（去首尾空白）；省略时取文章相对项目根的无扩展名路径。移动或重命名未显式声明 `id` 的文章会改变默认导出文件名与旧草稿关联 |
| `title`        | 必填，非空字符串，1–64 字符，同时也是自动发现文章的条件                                                                                 |
| `author`       | 可选，最多 16 字符                                                                                                                      |
| `cover`        | 可选，支持相对源文稿的项目内图片路径或 HTTPS 图片 URL；省略时自动回退至文章首张正文/生成图片，若全篇无图则校验失败                      |
| `summary`      | 可选，最多 120 字符                                                                                                                     |
| `sourceUrl`    | 可选，合法 URL                                                                                                                          |
| `comments`     | 可选评论配置，`open` 与 `fansOnly` 默认均为 `false`                                                                                     |
| `theme`        | 可选，覆盖项目默认 CSS 主题（内置主题 ID 或项目内 `.css` 相对路径）                                                                     |
| `codeTheme`    | 可选，覆盖项目默认 Shiki 代码主题                                                                                                       |
| `imageCaption` | 可选，覆盖项目默认图片图注策略                                                                                                          |

不得写入 `account`、`accountId` 或 `accounts`。目标公众号账号只在 CLI `draft push --account` 或本地 Web 工作台「投递」面板中选择；草稿回执与素材缓存由 `.fafa/state.json` 按真实 `appId` 隔离。
