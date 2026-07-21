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

| 字段           | 规则                                    |
| -------------- | --------------------------------------- |
| `id`           | 可选稳定文章 ID；省略时由源文件身份确定 |
| `title`        | 必填，1–64 字符，也是文章发现条件       |
| `author`       | 可选，最多 16 字符                      |
| `cover`        | 可选，项目内图片路径                    |
| `summary`      | 可选，最多 120 字符                     |
| `sourceUrl`    | 可选，合法 URL                          |
| `comments`     | 可选评论开关与粉丝限制                  |
| `theme`        | 可选，覆盖项目 CSS 主题                 |
| `codeTheme`    | 可选，覆盖项目 Shiki 主题               |
| `imageCaption` | 可选，覆盖项目图片图注策略              |

不得写入 `account`、`accountId` 或 `accounts`。公众号账号只在 `draft push --account` 时选择；草稿回执和素材缓存由 `.fafa/` 按账号隔离。
