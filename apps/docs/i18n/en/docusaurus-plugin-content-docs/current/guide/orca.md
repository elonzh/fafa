# Orca plugin

The FaFa Orca plugin (`apps/orca`) reuses the shared `packages/application` core to bring content library discovery, offline article validation, WeChat layout preview, document export, and draft box delivery directly into Orca's sidebar, command palette, and status bar.

## Workspace boundary & permissions

The plugin only inspects `fafa.config.yaml` at the root of Orca's local workspaces. It does not maintain a separate recent-libraries list, does not recursively discover nested projects, and skips remote SSH workspaces.

Because its Node worker runs FaFa builds, asset pipelines, and local project state directly, it uses the `trusted-worker` execution profile with the following minimal capabilities:

- `workspace:read`: Read the focused workspace and local workspace paths to discover `fafa.config.yaml`.
- `workspace:write`: Open Markdown articles and `fafa.config.yaml` in Orca's editor.
- `notifications:show`: Show notifications for library initialization, browser installation, and draft push results.
- `storage:own`: Remember the active content library, selected article, and selected project account across reloads.
- `settings:own`: Read FaFa plugin settings configured in Orca Settings (`home`, `browserPath`, `operationLimit`, `autoRefreshPreview`).

## Panels & preview

The plugin contributes two panels:

1. **FaFa (workspace control panel)**: Built with Orca native components across **Articles**, **Accounts**, and **History** tabs. Supports initializing a library, filtering articles, opening source files, running validation checks, updating workspace defaults and article front matter overrides (`theme`, custom CSS path, `codeTheme`, `imageCaption`), exporting HTML/PDF/PNG with missing-browser installation recovery, managing WeChat accounts, and inspecting operation history.
2. **FaFa Preview (WeChat preview panel)**: Renders `build.previewHtml` inside an offline sandboxed HTML frame (with inline data URLs for images, Mermaid, and LaTeX). Supports 760px desktop / 390px mobile width toggling, day/night outer canvas diagnostics, quick theme/code-theme/caption switching, one-shot export using the active appearance, and preflight + confirmed draft pushes.

Night diagnostic mode only darkens the outer canvas and panel controls while keeping the article surface light without recoloring theme styles or inverting images, Mermaid diagrams, or LaTeX formulas. Viewport width and appearance remain panel-only state and are never written to front matter, project config, or final WeChat HTML.

## Draft-box safety boundary

Just like the CLI and VS Code extension, the Orca plugin only delivers to the WeChat Official Account draft box and provides no publish command. Real draft writes require a side-effect-free preflight first, followed by explicit user confirmation; if source content or assets change after preflight, the worker rejects the stale build hash (`STALE_BUILD`).

## Install & load

### Install from GitHub / Orca Marketplace

The public plugin distribution repository is [`elonzh/orca-fafa`](https://github.com/elonzh/orca-fafa) (tagged with the `orca-plugin` topic for Orca's plugin directory):

```sh
orca plugin install elonzh/orca-fafa --json
```

When installed standalone outside the monorepo, the worker automatically invokes your local `fafa` CLI via its JSON protocol (resolving the `cliPath` setting, then `~/.local/bin/fafa`, then `PATH`), reusing the exact same shared application core. For production use, install the CLI via `npm install -g @elonzh/fafa`.

### Build, verify & load locally

From the repository root:

```sh
task orca:build
task orca:verify
```

`task orca:verify` builds workspace dependencies, verifies `plugin/dist/worker.mjs` has no non-builtin static imports, and runs `orca plugin validate`, `orca plugin inspect`, `orca plugin check`, and `orca plugin test`.

To load the local dev build into Orca:

```sh
orca plugin inspect apps/orca/plugin --json
orca plugin dev load apps/orca/plugin --json
```

On first load, Orca prints the granted capabilities and approval fingerprint; re-run with `--approve <fingerprint>` after reviewing the requested access. To stage a standalone Marketplace release directory, run `task orca:stage`.
