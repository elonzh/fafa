# Local Persistent Web Workbench

`@elonzh/fafa` includes a local persistent Web Workbench listening on `http://127.0.0.1:47890` by default (override with `--port`). Open it from your system browser, as an installed standalone PWA window, or inside Orca's built-in browser tab to manage multiple libraries, preview WeChat layouts in real time, export documents, and push drafts.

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

- Click **Libraries** in the top bar to browse local folders, add any folder containing `fafa.config.yaml`, or initialize a new library in place.
- Or run `fafa ui .` (add `--init` for uninitialized folders) from any project directory to reuse the running daemon and jump directly to that library.
- The library list lives in `<FAFA_HOME>/libraries.json` and never pollutes project Git repositories. Each library runs with an isolated runtime, cache, file watcher, and `/libraries/<id>` route.

## External Editor Watching & Live Preview Sync

The workbench intentionally focuses on layout preview, front matter overrides, validation, export, and draft delivery rather than replacing your Markdown editor. Keep writing in Orca, VS Code, Obsidian, Cursor, or with AI agents:

- `fs.watch` plus root `.gitignore` filtering monitors Markdown files, assets, and `fafa.config.yaml` in the active library;
- External saves stream SSE updates that hot-refresh the WeChat preview while **preserving scroll position**;
- Switch between `Desktop 760px` and `Mobile 390px`, toggle `Day` / `Night` outer reading appearance, or click **Copy for WeChat** to paste rich HTML directly into the WeChat editor.

> Night diagnostic mode only darkens the outer reading canvas and workbench chrome; the article container keeps a light content surface and never alters article colors or inverts images, Mermaid diagrams, or LaTeX formulas.

## Exporting HTML / PDF / PNG

The **Export Document** section reuses the shared application build, inherits the **current preview appearance** (`day` or `night`, with `-night` filename suffix), and does not call WeChat:

- **HTML**: works offline with no browser required;
- **PDF / PNG (default 390 CSS px)**: uses an explicit browser path, the version-matched managed Chromium runtime under `<FAFA_HOME>/browsers/`, or system Chrome/Edge, and never downloads automatically; when missing, click the install button to install the managed runtime and retry export;
- Check **Also save beside article** to write the exported file next to the Markdown source as well.

## WeChat Draft Box & Security Boundaries

- Manage WeChat accounts in `<FAFA_HOME>/config.json` from the **Accounts** modal; read APIs never return plaintext `appSecret`.
- Delivery is strictly two-step: **Preflight Draft** (side-effect free, showing action, upload/reuse counts, and build hash) → **Confirm Push to Drafts**. FaFa never publishes directly.
- The local server binds strictly to `127.0.0.1`, enforces `Host` and same-origin/CSRF checks on write requests, and uses a single-use launch ticket from `fafa ui` to set a persistent `HttpOnly; SameSite=Strict` session cookie so bookmarks and PWA icons open directly afterwards.

## Standalone PWA & Orca Workflow

- **Standalone PWA**: click **Install App** in Chrome/Edge or **Add to Dock** in Safari to launch FaFa Workbench like a native desktop window.
- **With Orca**: edit Markdown or collaborate with agents in Orca's main area while keeping `http://127.0.0.1:47890` open in an Orca embedded browser tab for side-by-side live WeChat preview.
