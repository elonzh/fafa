# Local Persistent Web Workbench

`@elonzh/fafa` includes a local persistent Web Workbench listening on `http://127.0.0.1:47890` by default (override with `--port`). Open it from your system browser, as an installed standalone PWA window, or inside Orca's built-in browser tab to manage multiple libraries, proof WeChat layouts in real time, export documents, and push drafts.

## Auto-Start Background Service (Recommended)

Install the user-level background service once so you never need to start a server per project:

```sh
fafa service install
fafa ui
```

- **macOS**: installs a user LaunchAgent (`~/Library/LaunchAgents/io.elonzh.fafa.plist`).
- **Linux**: installs a `systemd --user` service (`~/.config/systemd/user/fafa.service`).
- **Windows**: registers a logon scheduled task (`FaFaWorkbench`).

Service management commands:

```sh
fafa service status
fafa service restart
fafa service logs
fafa service stop
fafa service uninstall
```

To run temporarily in the foreground instead:

```sh
fafa ui --foreground
```

## Multi-Library Isolation

- Click **Libraries** at the top of the left sidebar to browse local folders, add any folder containing `fafa.config.yaml`, or initialize a new library in place. The article tree supports search filtering and drag-to-resize sidebar width (double-click the border to reset).
- Or run `fafa ui .` (add `--init` for uninitialized folders) from any project directory to reuse the running daemon and jump directly to that library; pass `--article <path>` (and optionally `--tab deliver`) to deep-link to a specific article or delivery tab, or add `--print-url` to print the URL without blocking or opening the system browser (ideal for scripts and AI agents).
- The library registry lives in `<FAFA_HOME>/libraries.json` and never pollutes project Git repositories. Each library runs with an isolated runtime, cache, file watcher, and `/libraries/<id>` route. Removing a library only unregisters it without deleting disk files.

## External Editor Watching & Live Preview Sync

The workbench intentionally focuses on layout proofing, front matter configuration, offline diagnostics, export, and draft delivery rather than replacing your Markdown editor. Keep writing in Orca, VS Code, Obsidian, Cursor, or with AI agents:

- `fs.watch` plus root `.gitignore` filtering monitors Markdown files, assets, and `fafa.config.yaml` in the active library;
- External saves stream SSE updates that hot-refresh the WeChat preview while **preserving scroll position**;
- The top bar provides `Desktop 760px` / `Mobile 390px` viewport switches, `Day` / `Night` outer reading canvas toggles, and one-click **Copy HTML** to paste rich HTML directly into the WeChat editor;
- The right **Inspector** under the **Style** tab groups **Article Style** (per-article front matter overrides with one-click **Reset**), **Library Defaults** (`fafa.config.yaml`), and **Offline Check** diagnostics.

> Night diagnostic mode only darkens the outer reading canvas and workbench chrome; the article container keeps a light content surface and never alters article colors or inverts images, Mermaid diagrams, or LaTeX formulas.

## Exporting HTML / PDF / PNG

The **Export** section under the right inspector's **Deliver** tab reuses the shared application build, inherits the **current preview appearance** (`day` or `night`, with `-night` filename suffix), and does not call WeChat:

- **HTML**: works offline with no browser required;
- **PDF / PNG (default 390 CSS px)**: uses an explicit browser path, the version-matched managed Chromium runtime under `<FAFA_HOME>/browsers/`, or system Chrome/Edge, and never downloads automatically; when missing, click the install button to install the managed runtime and retry export;
- Check **Also save beside article** to write the exported file next to the Markdown source as well.

## WeChat Draft Box & Security Boundaries

- Manage WeChat accounts in `<FAFA_HOME>/config.json` via **Accounts** at the bottom of the left sidebar (read APIs never return plaintext `appSecret`), and inspect local operation history via **History**.
- **WeChat Draft Box** under the **Deliver** tab is strictly two-step: **Preflight** (side-effect free, showing action, upload/reuse counts, and build hash) → **Push Draft** after confirmation. FaFa never publishes directly.
- The local server binds strictly to `127.0.0.1`, emits no cross-origin CORS headers, and enforces `Host`, `Origin`/`Sec-Fetch-Site`, and custom CSRF header checks on writes; any local browser or PWA bookmark can open `http://127.0.0.1:47890` directly without unlock friction.

## Standalone PWA & Orca Workflow

- **Standalone PWA**: click **Install App** in Chrome/Edge or **Add to Dock** in Safari to launch FaFa Workbench like a native window.
- **With Orca**: edit Markdown or collaborate with agents in Orca's main area, run `fafa ui . --article <article> --print-url` to get the direct article URL, and open it in an Orca embedded browser tab with `orca tab create --url "<url>" --focus` (or navigate to `http://127.0.0.1:47890`) for side-by-side live WeChat preview.
