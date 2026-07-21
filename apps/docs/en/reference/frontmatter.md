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

`title` is required and limited to 64 characters. `author` is limited to 16 and `summary` to 120. `cover` must resolve inside the project, while `sourceUrl` must be a valid URL. `theme`, `codeTheme` and `imageCaption` override project defaults.

Never add `account`, `accountId` or `accounts`. Account choice exists only on `draft push --account`; `.fafa/` isolates draft receipts and asset caches per account.
