# Front matter

Placed at the top of a Markdown file, article metadata describes the article itself and is independent of any WeChat account:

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

| Field          | Rule                                                                                                                                                                                                                         |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`           | Optional stable article ID (trimmed); derived from the project-relative note path without extension if omitted. Moving or renaming a note without an explicit `id` changes its default export filename and remote draft link |
| `title`        | Required non-empty string, 1–64 characters; also marks a Markdown file as discoverable                                                                                                                                       |
| `author`       | Optional, up to 16 characters                                                                                                                                                                                                |
| `cover`        | Optional project-local path (relative to the source note) or HTTPS image URL; falls back to the first body or generated image, failing validation if the article has no images                                               |
| `summary`      | Optional, up to 120 characters                                                                                                                                                                                               |
| `sourceUrl`    | Optional, valid URL                                                                                                                                                                                                          |
| `comments`     | Optional comment settings; both `open` and `fansOnly` default to `false`                                                                                                                                                     |
| `theme`        | Optional, overrides project CSS theme (preset ID or project-local `.css` path)                                                                                                                                               |
| `codeTheme`    | Optional, overrides project Shiki code theme                                                                                                                                                                                 |
| `imageCaption` | Optional, overrides project image-caption policy                                                                                                                                                                             |

Never add `account`, `accountId` or `accounts`. Target WeChat accounts are selected only via CLI `draft push --account` or the local Web Workbench **Deliver** panel; `.fafa/state.json` isolates draft receipts and asset caches per real `appId`.
