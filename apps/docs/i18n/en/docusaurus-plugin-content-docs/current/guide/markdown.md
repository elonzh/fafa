# Markdown and rich content

FaFa supports Markdown and GFM headings, paragraphs, emphasis, strikethrough, links, quotes, ordered and unordered lists, task lists, tables, separators, images, inline code and fenced code. Raw HTML is rejected for safety and WeChat compatibility.

## Code highlighting

Use a language identifier on fenced code. Shiki produces fully inline colors at build time; no runtime script is loaded. `defaults.codeTheme` sets the project default and `codeTheme` front matter overrides it per article.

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

Use `$E = mc^2$` inline and `$$...$$` for blocks. A restricted MathJax component turns LaTeX into static PNG assets without external fonts, links or runtime extensions. Final HTML retains no MathJax script, LaTeX source or inline SVG.

## Images and captions

Local images must stay inside the project; HTTPS remote images are also supported. `imageCaption` accepts `title-first`, `alt-first`, `title-only`, `alt-only`, `filename` or `none`. Body images use WeChat's article-image API and do not enter the permanent media library; only covers use permanent media.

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

You may also specify `appId`, `nickname`, and `serviceType` (`0` release, `1` develop, `2` trial) inline without `ref`. Card cover images use the standard inline image hashing and `/cgi-bin/media/uploadimg` pipeline; WeChat recommends a **5:4** ratio (e.g., `1080×864`), and FaFa warns when the ratio deviates.

Local preview and offline HTML/PDF/PNG exports render a static preview card and badge; draft delivery emits WeChat `<mp-common-miniprogram>` and `data-miniprogram-*` markup.
