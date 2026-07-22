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
