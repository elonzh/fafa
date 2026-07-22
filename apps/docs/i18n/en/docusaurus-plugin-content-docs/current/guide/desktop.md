# Desktop app

The Electron desktop app targets macOS and combines project selection, a recursive article tree, editing, preview, themes and draft operations. It reuses `@fafa/application` rather than implementing separate Markdown or WeChat behavior.

## Workflow

1. Open a directory containing `fafa.config.yaml`.
2. Select an article and edit the source Markdown.
3. Review diagnostics and the WeChat-style preview.
4. Choose a CSS theme, Shiki code theme or `imageCaption`; article-level choices are saved to front matter.
5. Run preflight, select an account and provide explicit confirmation before a draft write.

File watching uses the same `.gitignore` policy as discovery. Interface language is local UI state and never enters project configuration or front matter.

Formal DMG and ZIP artifacts include the executable CLI, both UI languages, themes, Shiki, MathJax, Mermaid and native Sharp. Public macOS artifacts must be signed and notarized; development directory packages are not releases.
