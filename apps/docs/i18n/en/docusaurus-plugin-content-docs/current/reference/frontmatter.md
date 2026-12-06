# Front matter

Article metadata describes the article and is independent of any WeChat account:

```yaml
---
id: my-article
title: Article title
author: Author
cover: ./my-article/cover.png
summary: Share-card summary
sourceUrl: https://example.com/original
comments:
  open: false
  fansOnly: false
theme: default
codeTheme: github-light
imageCaption: alt-first
---
```

| Field          | Rule                                                                  |
| -------------- | --------------------------------------------------------------------- |
| `id`           | Optional stable article ID; derived from source note if omitted       |
| `title`        | Required, 1–64 characters; also marks a Markdown file as discoverable |
| `author`       | Optional, up to 16 characters                                         |
| `cover`        | Optional, project-local image path                                    |
| `summary`      | Optional, up to 120 characters                                        |
| `sourceUrl`    | Optional, valid URL                                                   |
| `comments`     | Optional comment toggle and fans-only flag                            |
| `theme`        | Optional, overrides project CSS theme                                 |
| `codeTheme`    | Optional, overrides project Shiki code theme                          |
| `imageCaption` | Optional, overrides project image-caption policy                      |

Never add `account`, `accountId` or `accounts`. Account choice exists only on `draft push --account`; `.fafa/` isolates draft receipts and asset caches per account.
