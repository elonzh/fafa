# Local Persistent Web Workbench

`@elonzh/fafa` includes a local persistent Web Workbench listening on `http://127.0.0.1:47890` by default (initial startup accepts `--port`; if a daemon is already running, `fafa ui` reuses that running instance's port). Open it from your system browser, as an installed standalone PWA window, or inside Orca's built-in browser tab to manage multiple libraries, proof WeChat layouts in real time, export documents, and push drafts.

## User-Level Background Service (Recommended)

Install the user-level background service once so it runs in your login session without keeping a terminal open per project:

```sh
fafa service install
fafa ui
```

- **macOS**: installs a user GUI-session LaunchAgent (`~/Library/LaunchAgents/io.elonzh.fafa.plist`) that starts when you sign in.
- **Linux**: installs a `systemd --user` service (`~/.config/systemd/user/fafa.service`).
- **Windows**: registers a logon scheduled task (`FaFaWorkbench`) for the current user.

Service management commands (the service stores the Node and `fafa` CLI paths at install time; run `fafa service uninstall` before uninstalling `@elonzh/fafa`):

```sh
fafa service status
fafa service restart
fafa service logs
fafa service stop
fafa service uninstall
```

Without the background service installed, plain `fafa ui` listens in the current terminal and opens your browser; to explicitly run temporarily in the foreground:

```sh
fafa ui --foreground
```

## Multi-Library Isolation

- Click **Libraries** at the top of the left sidebar to browse local folders, add any folder containing `fafa.config.yaml`, or initialize a new library in place. The article tree supports search filtering and drag-to-resize sidebar width (double-click the border to reset).
- Or run `fafa ui .` from a content library root containing `fafa.config.yaml` (add `--init` to initialize an empty folder) to reuse the running daemon and jump directly to that library; pass `--article <path>` (and optionally `--tab deliver`) to deep-link to a specific article or delivery tab. Add `--print-url` to automatically ensure the background workbench is ready and print only a single ready-to-open URL to stdout without opening a browser or blocking (cannot be combined with `--foreground`).
- The library registry lives in `<FAFA_HOME>/libraries.json` and never pollutes project Git repositories. Each library runs with an isolated runtime, in-memory preview cache, file watcher, and `/libraries/<id>` route. Removing a library only unregisters it without deleting disk files.

## External Editor Watching & Live Preview Sync

The workbench intentionally focuses on layout proofing, front matter configuration, offline diagnostics, export, and draft delivery rather than replacing your Markdown editor. Keep writing in Orca, VS Code, Obsidian, Cursor, or with AI agents:

- `fs.watch` plus root `.gitignore` filtering monitors Markdown files, assets, and `fafa.config.yaml` in the active library (ignored files do not trigger file watching, though explicit references remain readable);
- External saves stream SSE updates that hot-refresh the WeChat preview while **preserving scroll position**; editing an embedded Obsidian shared note also refreshes the currently open host article preview;
- The top bar provides `Desktop 760px` / `Mobile 390px` viewport switches, `Day` / `Night` outer reading canvas toggles, and one-click **Copy HTML** to paste rich HTML directly into the WeChat editor;
- The right **Inspector** under the **Style** tab groups **Article Style** (per-article front matter overrides with one-click **Reset**), **Library Defaults** (`fafa.config.yaml`), and **Offline Check** diagnostics.

> Night diagnostic mode only darkens the outer reading canvas and workbench chrome; the article container keeps a light content surface and never alters article colors or inverts images, Mermaid diagrams, or LaTeX formulas.

## Exporting HTML / PDF / PNG

The **Export** section under the right inspector's **Deliver** tab reuses the shared application build, inherits the **current preview appearance** (`day` or `night`, with `-night` filename suffix), and does not call WeChat:

- **HTML**: works with no extra Chromium export runtime required;
- **PDF (A4) & PNG (default 390 CSS px, 2x scale)**: uses the version-matched managed Chromium runtime under `<FAFA_HOME>/browsers/` or system Chrome/Edge, and never downloads automatically (use the `fafa export` CLI to pass a custom browser path or PNG width; the workbench desktop/mobile viewport toggle does not change PNG export width). When missing, click the install button to download the managed runtime, then click **Retry Export** once installation finishes;
- Check **Also save beside article** to write the exported file next to the Markdown source as well (refuses overwriting symlinks).

## WeChat Draft Box & Security Boundaries

- Manage WeChat accounts in `<FAFA_HOME>/config.json` via **Accounts** at the bottom of the left sidebar (read APIs never return plaintext `appSecret`), and inspect local operation history via **History**.
- **WeChat Draft Box** under the **Deliver** tab is strictly two-step: **Preflight** (no WeChat writes; shows action, upload/reuse counts, and build hash) → **Push Draft** after explicit confirmation (verified server-side against `buildHash`, real `appId`, and action). FaFa never publishes directly.
- **Access & isolation**: the local server binds strictly to loopback `127.0.0.1` and emits no cross-origin CORS headers. Every request is checked against the `Host` allowlist (`/api/health` is host-checked for local health probes); all other `/api/*` requests validate same-origin `Origin` / `Sec-Fetch-Site` headers, and write requests additionally require the custom CSRF header. Any local browser or PWA bookmark can open `http://127.0.0.1:47890` directly without unlock friction. Library articles, caches, config, exports, drafts, and history are isolated per `libraryId`; accounts, library registry, and browser runtime are shared under `<FAFA_HOME>`.

## Standalone PWA & Orca Workflow

- **Standalone PWA**: click **Install App** in Chrome/Edge or **Add to Dock** in Safari to open FaFa Workbench like a standalone window (it still requires the local background service to be running).
- **With Orca**: edit Markdown or collaborate with agents in Orca's main area and run `orca tab create --url "$(fafa ui . --article "<article>" --print-url)" --focus` to open that exact article in an Orca embedded browser tab in one line for side-by-side live WeChat preview.
