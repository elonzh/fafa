# Content directories

FaFa never copies article prose into a separate database. Each project is bounded by the directory containing `fafa.config.yaml`; the local Web Workbench only keeps a registry of local library paths under `<FAFA_HOME>/libraries.json`, with an isolated runtime and watcher per library.

## One or more roots

```yaml
version: 1
contentDirs:
  - articles
  - notes/public
```

Every entry must be an existing project-relative directory. Roots cannot overlap, duplicate one another or escape the project (including canonical symlink checks). Discovery is recursive, so articles do not need to sit directly under a root.

When `contentDirs` is omitted, the configuration directory itself is used:

```yaml
version: 1
defaults:
  theme: default
```

## Automatic discovery and `.gitignore`

- **Article discovery**: recursive scanning under `contentDirs` skips dot-prefixed hidden entries and generated directories (`.fafa`, `node_modules`, `dist`, `out`, `release`, `coverage`). Only Markdown files with a non-empty `title` in front matter are listed as articles (full metadata validation runs during build/check).
- **`.gitignore` filtering**: if the configuration directory contains `.gitignore`, automatic discovery and local Web Workbench file watching both follow it.
- **Explicit selection**: ignored Markdown files are absent from automatic discovery and the content tree, yet an explicitly specified article is still allowed as long as it resides inside a configured `contentDirs` root. Shared project assets and Obsidian embedded notes may sit outside `contentDirs` as long as they remain inside the project root.

## Local state (`.fafa/`)

`.fafa/` is runtime state rather than authoritative content and must remain ignored by Git, but its files serve two different roles:

- **Disposable & reproducible**: `.fafa/previews/` (CLI previews), `.fafa/exports/` (default exports), and temporary build files can be cleared safely at any time.
- **Draft identity receipts**: `.fafa/state.json` stores per-account (keyed by real `appId`) draft `media_id` receipts, uploaded asset hash caches, and local operation history. Deleting `.fafa/state.json` removes the link to previously created WeChat drafts (FaFa does not reverse-match existing drafts in WeChat), so the next push will create a new draft. Preserve `.fafa/state.json` when migrating a project if you want to keep updating the same remote drafts in place.
