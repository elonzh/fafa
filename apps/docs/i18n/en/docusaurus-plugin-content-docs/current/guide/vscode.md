# VS Code extension

The extension manages the currently open folder or multi-root workspace. It looks for `fafa.config.yaml` at each workspace root, keeps no recent-library list and does not recursively discover nested projects.

The FaFa Activity Bar view contains project/article trees, accounts and local operations. Tree items and editor context menus open, validate and preview articles; diagnostics appear in Problems and map back to source Markdown.

The preview uses a floating action menu rather than a fixed toolbar. It supports:

- CSS theme, Shiki code theme and `imageCaption` selection, persisted to article front matter.
- Unrestricted desktop width and a 390px mobile width, without a fake device shell.
- Day and night reading environments for checking the overall reading experience against a dark outer canvas.
- Synchronized scrolling between editor and preview.
- Side-effect-free preflight and explicitly confirmed `draft push` to the draft box.

Day is the default. Night diagnostics darken the outer preview canvas and FaFa controls while keeping a light content surface. The theme's own text, background, code and image colors remain untouched, so a transparent light theme does not lose contrast on black. It is not an exact simulation of any particular WeChat client's color-conversion algorithm. Display mode and width are retained only in the current preview panel and never enter project configuration, front matter or final WeChat HTML. When an export starts from the preview, its current display mode is used as a one-shot export option.

## Export

Article tree items, Explorer, Markdown editors, the preview Webview context menu and the preview floating menu all invoke the same `fafa.exportArticle` command. Ordinary entry points ask for a format and day/night appearance; the preview floating menu uses the current preview appearance. VS Code then opens a save dialog. The default filename uses the article ID, adds `-night` for night exports, and defaults to the source article directory. Default filenames preserve Unicode while replacing cross-platform forbidden characters and guarding Windows-reserved names. FaFa builds the article through the shared application layer only after you confirm the destination, then writes the bytes through the VS Code filesystem API.

Night export is a static dark outer canvas with a light content surface. It neither recolors nor inverts the article theme, code, ordinary images, Mermaid or LaTeX, and it never writes appearance to source content or project configuration. HTML, PDF and PNG all support the same appearance option.

Three formats are available:

- HTML: a self-contained document that works without a browser.
- PDF: A4 with backgrounds preserved.
- PNG: a full-page long image, 390 CSS px wide at device pixel ratio 2 by default, producing a 780-pixel-wide image.

PDF and PNG resolve a browser in this order:

1. the absolute Chrome, Edge or Chromium executable configured in `fafa.browserPath`;
2. a FaFa-managed runtime matching the current Playwright Core version and platform;
3. the system Chrome or Edge stable channel.

The VSIX contains only the `playwright-core` JavaScript package and no Chromium binary. Extension activation and ordinary exports never download a browser. When no browser is available, the extension only offers to install the FaFa browser or open the `fafa.browserPath` setting. A matching Chromium Headless Shell is written to `<FAFA_HOME>/browsers/` only after the user explicitly chooses installation; it is never stored in project `.fafa/`. After installation or opening the setting, the extension explicitly asks you to run the export again instead of also reporting the stale missing-browser error.

Export requires a trusted workspace, but it does not call WeChat, run draft preflight, upload assets or invoke draft APIs. The document comes from the clean shared application build; FaFa never captures the preview Webview DOM, and the export contains no floating menu, synchronization script, device shell or source-position marker.

Release VSIX files are built separately for `darwin-arm64`, `darwin-x64`, `win32-x64` and `linux-x64`, so native Sharp matches the host platform.
