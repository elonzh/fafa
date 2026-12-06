# CLI reference

Global options are `--project <path>`, `--home <path>`, `--language <locale>` (`en` or `zh-CN`), and `--json` for the stable machine protocol (diagnostics go to stderr).

| Command                                                                                                                           | Purpose                                                |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `fafa ui [directory] [--article <path>] [--tab style\|deliver] [--print-url] [--port <port>] [--foreground] [--init] [--no-open]` | open, start, or print a direct local Web Workbench URL |
| `fafa service install\|uninstall\|status\|start\|stop\|restart\|logs`                                                             | manage the auto-start background daemon                |
| `fafa init [directory]`                                                                                                           | initialize a project                                   |
| `fafa articles`                                                                                                                   | list recursively discovered articles                   |
| `fafa check <article>`                                                                                                            | offline validation                                     |
| `fafa render <article> [--out <path>]`                                                                                            | create an offline preview                              |
| `fafa export <article> [options]`                                                                                                 | export HTML, PDF, or PNG                               |
| `fafa browser status [--browser-path <path>]`                                                                                     | inspect the export browser                             |
| `fafa browser install`                                                                                                            | explicitly install the managed browser                 |
| `fafa theme list\|set`                                                                                                            | inspect or set a CSS theme                             |
| `fafa code-theme list\|set`                                                                                                       | inspect or set a Shiki theme                           |
| `fafa image-caption list\|set`                                                                                                    | inspect or set `imageCaption`                          |
| `fafa draft push <article> --account <id> [--dry-run]`                                                                            | preflight or write a draft                             |
| `fafa operations [--limit <number>]`                                                                                              | inspect local operation history                        |
| `fafa account add\|list\|remove\|probe`                                                                                           | manage accounts and probe without writes               |

Checking, rendering, or exporting input from stdin requires `-` as the article argument plus `--source-path` so relative assets and Obsidian embeds have an existing note identity. `draft push --dry-run` is a side-effect-free preflight. A real write requires explicit confirmation and only reaches the draft box.

## Exit codes

| Exit code | Meaning                                         |
| --------- | ----------------------------------------------- |
| `0`       | Success                                         |
| `2`       | Command usage, project, or configuration error  |
| `3`       | Content validation, asset, or stale build error |
| `4`       | Missing account or credentials                  |
| `5`       | WeChat API or draft delivery failure            |
| `1`       | Unclassified internal error                     |

## Export

Validate the source offline before selecting a one-time output format and appearance:

```sh
fafa --project . check content/hello.md
fafa --project . export content/hello.md --format html
fafa --project . export content/hello.md --format pdf --out article.pdf
fafa --project . export content/hello.md --format png --width 430
fafa --project . export content/hello.md --format png --appearance night
cat draft.md | fafa --project . export - --source-path content/hello.md --format html
```

`--format` defaults to `html`; `--appearance` accepts `day` or `night` and defaults to `day`. Night mode uses a dark outer canvas and light content surface while preserving the theme, code, ordinary images, Mermaid and LaTeX colors. Appearance is never persisted to front matter, project configuration or WeChat HTML.

Without `--out`, FaFa writes `.fafa/exports/<article-id>.<format>`; night exports use `.fafa/exports/<article-id>-night.<format>`. PNG defaults to 390 CSS pixels at device scale factor 2; `--width` accepts 240–2000 and only affects PNG. HTML needs no browser, PDF uses A4, and PNG captures the full article. Every format reuses the shared application build and never calls WeChat or changes Markdown, front matter, or project configuration. Default filenames preserve Unicode article IDs while replacing cross-platform forbidden characters and guarding Windows-reserved names, so distinct Chinese IDs do not collapse to the same ASCII placeholder.

PDF and PNG resolve a runtime in this order:

1. a Chrome or Edge executable selected with `--browser-path <path>`;
2. a managed runtime under the FaFa user directory that matches the current Playwright Core version, platform, and architecture;
3. the official Playwright system `chrome` and `msedge` stable channels.

FaFa depends only on Playwright Core, bundles no Chromium, and never downloads a browser automatically. Inspect availability first:

```sh
fafa browser status
fafa browser status --browser-path /path/to/chrome
```

Only run the installer when you explicitly want the managed download:

```sh
fafa browser install
```

The runtime is installed under `browsers/` in the FaFa user directory, not project `.fafa/`. HTML continues to work when no browser is available; PDF and PNG return the stable `BROWSER_NOT_FOUND` error.
