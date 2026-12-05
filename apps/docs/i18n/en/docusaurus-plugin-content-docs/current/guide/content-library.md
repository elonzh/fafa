# Content directories

FaFa never copies article prose into a separate database. Each project is bounded by the directory containing `fafa.config.yaml`; the local Web Workbench only keeps a registry of local library paths under `<FAFA_HOME>/libraries.json`, with an isolated runtime and watcher per library.

## One or more roots

```yaml
version: 1
contentDirs:
  - articles
  - notes/public
```

Every entry must be an existing project-relative directory. Roots cannot overlap, duplicate one another or escape the project. Discovery is recursive, so articles do not need to sit directly under a root.

When `contentDirs` is omitted, the configuration directory itself is used:

```yaml
version: 1
defaults:
  theme: default
```

## `.gitignore`

If the configuration directory contains `.gitignore`, automatic discovery and local Web Workbench file watching both follow it. Generated directories such as `.fafa`, `node_modules`, `dist`, `out`, `release` and `coverage` are also excluded.

Ignored Markdown is absent from automatic discovery. A project-local file explicitly specified through the CLI or a document reference is still allowed. This keeps drafts out of the tree without making an explicit operation impossible.

## Local state

Previews, draft receipts, build hashes and asset caches live only in `.fafa/`. It is runtime state rather than authoritative content and must remain ignored by Git.
