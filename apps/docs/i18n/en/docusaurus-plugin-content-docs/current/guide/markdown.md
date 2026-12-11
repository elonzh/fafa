# Markdown and rich content

FaFa supports Markdown and GFM headings, paragraphs, emphasis, strikethrough, inline and reference-style links/images, quotes, ordered lists (preserving start numbers), unordered lists, task lists (preserving `☑` / `☐` check state), tables (preserving column alignment), separators, inline code, and fenced code. Raw HTML is rejected for safety and WeChat compatibility.

## Code highlighting

Use a language identifier on fenced code blocks:

````md
```ts
const draft = await fafa.build(article);
```
````

Shiki produces fully inline colors at build time; no runtime script is loaded. `defaults.codeTheme` sets the project default and `codeTheme` front matter overrides it per article.

## Mermaid

````md
```mermaid
flowchart LR
  SOURCE[Markdown] --> CHECK[Preflight]
  CHECK --> DRAFT[Draft box]
```
````

Mermaid becomes a static PNG during the build. CSS variables and `color-mix()` are resolved first. Final HTML contains no SVG, source diagram or Mermaid runtime, and the PNG follows the normal asset hash and body-image upload path.

## LaTeX

Use `$E = mc^2$` inline and a standalone block for display math:

```md
$$
\int_0^1 x^2\,dx = \frac{1}{3}
$$
```

A restricted MathJax component turns LaTeX into static PNG assets without external fonts, links or runtime extensions. Final HTML retains no MathJax script, LaTeX source or inline SVG.

## Images and captions

Local images must stay inside the project; HTTPS remote images are also supported (downloaded during build with private-network SSRF and size protections). `imageCaption` accepts `title-first`, `alt-first`, `title-only`, `alt-only`, `filename` or `none`. For example:

```md
![Alternative text](./assets/diagram.png "Display title")
```

Body images (including Mermaid, LaTeX, and Mini Program card covers) use WeChat's article-image API (`/cgi-bin/media/uploadimg`) and do not enter the permanent media library; only draft covers use permanent media.

## WeChat Mini Programs

The target Mini Program must be linked to the WeChat Official Account in the MP console. FaFa supports declarative Markdown syntax for all three WeChat embed forms (without raw HTML) and optional aliases in `fafa.config.yaml` under `miniprograms`.

### Text link

Use the `miniprogram://` scheme with either a configured alias or a literal `appId`:

```md
Open [the demo store](miniprogram://shop/pages/product/detail?id=42) or [home](miniprogram://wx1234567890abcdef/pages/index/index "Demo Store").
```

### Image link

Wrap a standard Markdown image with a `miniprogram://` link:

```md
[![Campaign poster](./assets/poster.png)](miniprogram://shop/pages/promo/index)
```

### Mini Program card

Use a `miniprogram` fenced YAML block (`wechat-miniprogram` is also accepted):

````md
```miniprogram
ref: shop
title: Featured picks
path: pages/product/detail?id=42
image: ./assets/card-cover.png
```
````

Card fields:

| Field         | Required  | Description                                                                                            |
| ------------- | --------- | ------------------------------------------------------------------------------------------------------ |
| `ref`         | Either/or | Alias registered under `miniprograms` in `fafa.config.yaml`                                            |
| `appId`       | Either/or | Inline Mini Program `AppID` (required when `ref` is omitted; overrides alias if both are present)      |
| `title`       | Yes       | Non-empty card title                                                                                   |
| `image`       | Yes       | Card cover image (project-local or HTTPS; WeChat recommends **5:4**, e.g. `1080×864`, warns otherwise) |
| `path`        | No        | Page path (overrides alias default; a `?query`-only value appends to the alias default path)           |
| `nickname`    | No        | Mini Program display name (overrides alias)                                                            |
| `serviceType` | No        | Release channel: `0` release (default), `1` develop, `2` trial                                         |

Local preview and offline HTML/PDF/PNG exports do not launch WeChat Mini Programs; they render a static preview card or link badge (text and image links preserve a configured `fallbackUrl` HTTPS `href` locally; cards do not use `fallbackUrl`). Draft delivery emits WeChat `<mp-common-miniprogram>` and `data-miniprogram-*` markup.
