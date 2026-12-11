# CLI reference

## Global options & environment variables

All commands accept these global options:

```text
--project <path>     Project directory containing fafa.config.yaml
--home <path>        Override the user-level config, credentials, and browsers directory (<FAFA_HOME>)
--language <locale>  Pin CLI output language: zh-CN (default) or en
--json               Emit stable JSON protocol (results on stdout, diagnostics on stderr; --help/--version stay human-readable)
```

Environment variable precedence:

- **User directory (`<FAFA_HOME>`)**: `--home` → `FAFA_HOME` → platform default (macOS `~/Library/Application Support/fafa`, Linux/Windows `~/.config/fafa`).
- **CLI language**: `--language` → `FAFA_LANGUAGE` → `LC_ALL` → `LC_MESSAGES` → `LANG` (empty values are skipped; non-Chinese locales map to `en`; defaults to `zh-CN`). Web Workbench UI language is stored separately in browser `localStorage` and defaults to `zh-CN`.
- **Account secret env var**: `fafa account add --app-secret-env <ENV_NAME>` reads whichever environment variable name you pass (for example `WECHAT_APP_SECRET`); FaFa never implicitly reads a hardcoded variable name.

## Common commands

| Command                                                                                                                                                        | Purpose                                                                                 |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `fafa ui [dir] [--article <path>] [--tab style\|deliver] [--print-url] [--port <port>] [--foreground] [--init] [--no-open]`                                    | open, start, or print a direct local Web Workbench URL (alias `serve`)                  |
| `fafa service install [--port <port>] \| uninstall \| status \| start \| stop \| restart \| logs [--lines <1-2000>]`                                           | manage the user-level background daemon (`logs` defaults to 80 lines)                   |
| `fafa init [directory]`                                                                                                                                        | create `fafa.config.yaml` in the target directory                                       |
| `fafa articles`                                                                                                                                                | list recursively discovered articles                                                    |
| `fafa check <article> [--source-path <path>]`                                                                                                                  | validate and build an article without calling WeChat                                    |
| `fafa render <article> [--out <path>] [--source-path <path>]`                                                                                                  | write a self-contained HTML preview (defaults to `.fafa/previews/`)                     |
| `fafa export <article> [--format html\|pdf\|png] [--appearance day\|night] [--out <path>] [--width <240-2000>] [--browser-path <path>] [--source-path <path>]` | export standalone HTML, PDF (A4), or PNG long image without calling WeChat              |
| `fafa browser status [--browser-path <path>]`                                                                                                                  | inspect available export browser runtimes                                               |
| `fafa browser install`                                                                                                                                         | explicitly download the managed Chromium runtime                                        |
| `fafa options`                                                                                                                                                 | list built-in themes, 8 supported code themes, 6 caption modes, and default config keys |
| `fafa draft push <article> [--account <id>] [--dry-run] [--confirm-hash <hash>]`                                                                               | preflight or push a WeChat draft after confirmation                                     |
| `fafa operations [--limit <1-500>]`                                                                                                                            | inspect local operation history (defaults to 50 entries)                                |
| `fafa account add --id <id> --name <name> --app-id <wx...> [--test] [--app-secret-env <ENV>] \| list \| remove <id> \| probe <id>`                             | manage accounts and run read-only token/draft probe                                     |

### Key option details

- **Reading from stdin**: `check`, `render`, and `export` accept `-` as `<article>` together with `--source-path <existing-note.md>` so relative assets, Obsidian embeds, and article identity resolve deterministically; stdin must contain full front matter.
- **Workbench URL flags**:
  - `--print-url`: ensures the background workbench is ready and prints only a single bare URL to stdout (ideal for scripts and `orca tab create --url "$(fafa ui . --print-url)"`; mutually exclusive with `--foreground`).
  - `--json ui ... --print-url`: prints structured JSON with the URL at `data.launchUrl`.
  - `--no-open`: suppresses opening the system browser only, and may still block in the foreground if no service is running; use `--print-url` to start in the background and print the URL.
- **Draft confirmation & default account**:
  - The first added account becomes the default account and is used when `--account` is omitted on `draft push`.
  - `draft push --dry-run` never calls WeChat APIs (HTTPS images in the article are still downloaded during build) and returns the planned action, upload/reuse counts, and `buildHash`.
  - Real `draft push` prompts for explicit confirmation in an interactive TTY; in non-interactive terminals or scripts you must pass `--confirm-hash <buildHash>` matching the preflight plan. Any change after preflight is rejected with exit code `3`.
- **Account probe scope**: `fafa account probe <id>` verifies `access_token` retrieval and read-only draft listing (and may refresh the local token cache); it does not write drafts or guarantee write/upload permissions.

## Exit codes

| Exit code | Meaning                                                                                             |
| --------- | --------------------------------------------------------------------------------------------------- |
| `0`       | Success                                                                                             |
| `2`       | Command usage, project/config error, or missing browser (`BROWSER_NOT_FOUND`)                       |
| `3`       | Content validation, asset, missing confirmation, or stale build-hash error                          |
| `4`       | Missing account or credentials                                                                      |
| `5`       | WeChat API or draft delivery failure                                                                |
| `1`       | Unclassified internal error, or export/install failure (`EXPORT_FAILED` / `BROWSER_INSTALL_FAILED`) |

## Export

Validate the source before selecting a one-time output format and appearance:

```sh
fafa --project . check content/hello.md
fafa --project . export content/hello.md --format html
fafa --project . export content/hello.md --format pdf --out article.pdf
fafa --project . export content/hello.md --format png --width 430
fafa --project . export content/hello.md --format png --appearance night
cat draft.md | fafa --project . export - --source-path content/hello.md --format html
```

`--format` defaults to `html`; `--appearance` accepts `day` or `night` and defaults to `day`. Night mode uses a dark outer canvas and light content surface while preserving the theme, code, ordinary images, Mermaid and LaTeX colors. Appearance is never persisted to front matter, project configuration or WeChat HTML.

Without `--out`, FaFa writes `.fafa/exports/<article-id>.<format>`; night exports use `.fafa/exports/<article-id>-night.<format>`. PNG defaults to 390 CSS pixels at device scale factor 2; `--width` accepts 240–2000 and only affects PNG. HTML needs no browser, PDF uses A4, and PNG captures the full article. Every format reuses the shared application build and never calls WeChat or changes Markdown, front matter, or project configuration. Default filenames preserve normalized Unicode article IDs with UTF-8 byte-safe truncation while replacing cross-platform forbidden characters and guarding Windows-reserved names.

PDF and PNG resolve a runtime in this order:

1. a Chrome or Edge executable selected with `--browser-path <path>`;
2. a managed runtime under `<FAFA_HOME>/browsers/` matching the current Playwright Core version, platform, and architecture (automatically falling back to system Chrome/Edge if the managed binary fails to launch);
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

The runtime is installed under `<FAFA_HOME>/browsers/`, not project `.fafa/`. HTML continues to work when no browser is available; PDF and PNG return the stable `BROWSER_NOT_FOUND` error (exit code `2`).
