# VS Code extension

The extension manages the currently open folder or multi-root workspace. It looks for `fafa.config.yaml` at each workspace root, keeps no recent-library list and does not recursively discover nested projects.

The FaFa Activity Bar view contains project/article trees, accounts and local operations. Tree items and editor context menus open, validate and preview articles; diagnostics appear in Problems and map back to source Markdown.

The preview uses a floating action menu rather than a fixed toolbar. It supports:

- CSS theme, Shiki code theme and `imageCaption` selection, persisted to article front matter.
- Unrestricted desktop width and a 390px mobile width, without a fake device shell.
- Synchronized scrolling between editor and preview.
- Side-effect-free preflight and explicitly confirmed `draft push` to the draft box.

Preview-only widths, scripts and source-position markers never enter project configuration, front matter or final WeChat HTML.

Release VSIX files are built separately for `darwin-arm64`, `darwin-x64`, `win32-x64` and `linux-x64`, so native Sharp matches the host platform.
