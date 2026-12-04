# FaFa Orca Plugin

Orca plugin entry (`@fafa/orca`) for FaFa, reusing `@fafa/application` and its shared rendering, validation, export, and WeChat draft box services.

## Capabilities & Surfaces

- **Trusted Worker (`dist/worker.mjs`)**: Directly executes `@fafa/application`, `@fafa/config`, `@fafa/exporter`, `@fafa/renderer-wechat`, and `@fafa/wechat-adapter`.
- **FaFa Sidebar Panel (`dist/workspace.mjs`, `ui: "components"`)**:
  - Local Orca workspace discovery (`fafa.config.yaml` at workspace roots) & library initialization
  - Article list with search, open-in-editor, check diagnostics, workspace defaults, and article front matter overrides (`theme`, custom CSS path, `codeTheme`, `imageCaption`)
  - HTML/PDF/PNG export with day/night outer canvas selection and missing-browser installation recovery
  - Two-step WeChat draft box delivery (side-effect-free preflight + explicit confirmation + `buildHash` freshness check)
  - WeChat account management (add/edit/select/probe/remove) and operation history
- **FaFa Preview Panel (`panels/preview.html`, `ui: "html"`)**:
  - Offline WeChat HTML preview with 760px / 390px viewport switcher and day/night outer canvas diagnostic toggle
  - Quick theme, code theme, and image caption switches
  - One-click export (`files.saveAs` or workspace default filename) and preflight + confirmed draft push
- **Commands, Status Bar & Settings**: Command palette entries (`fafa.*`), dynamic status bar item (`fafa-status`), and plugin settings (`home`, `browserPath`, `operationLimit`, `autoRefreshPreview`).

## Build & Verify

```sh
task orca:build
task orca:verify
```

## Load Locally in Orca

```sh
orca plugin inspect apps/orca/plugin --json
orca plugin dev load apps/orca/plugin --json
```

Because this plugin uses the `trusted-worker` execution profile, Orca will display the requested capabilities and ask you to confirm with `--approve <fingerprint>` before loading.
