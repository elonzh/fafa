# Content directories

FaFa does not maintain a separate content-library database. A project is the directory containing `fafa.config.yaml`; the VS Code extension uses the currently open folder or multi-root workspace.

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

If the configuration directory contains `.gitignore`, automatic discovery, the desktop content tree and file watching all follow it. Generated directories such as `.fafa`, `node_modules`, `dist`, `out`, `release` and `coverage` are also excluded.

Ignored Markdown is absent from automatic discovery. A project-local file explicitly specified through the CLI, a picker or a document reference is still allowed. This keeps drafts out of the tree without making an explicit operation impossible.

## Local state

Previews, draft receipts, build hashes and asset caches live only in `.fafa/`. It is runtime state rather than authoritative content and must remain ignored by Git.
