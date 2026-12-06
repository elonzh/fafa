# Getting started

FaFa treats Markdown, front matter and local assets as the source of truth. It creates WeChat-compatible HTML and writes only to the WeChat Official Account draft box. Final publishing remains a manual action in WeChat.

## Create a project

With Node.js 22 or newer, install the CLI globally via npm and initialize a project:

```sh
npm install -g @elonzh/fafa
fafa init ./my-content
cd my-content
```

If you cloned the repository, you can also run the bundled example:

```sh
pnpm fafa --project examples/getting-started articles
```

`fafa.config.yaml` defines the project. When `contentDirs` is omitted, its own directory is the content root. FaFa recursively discovers Markdown files with a `title` in front matter.

## Validate and preview

```sh
fafa --project . check article.md
fafa --project . render article.md
```

`check` is fully offline. `render` writes a self-contained preview to `.fafa/previews/` by default. You can also run `fafa ui .` to open the local persistent Web Workbench for live preview that hot-reloads whenever you save in an external editor. Shiki, Mermaid, LaTeX, image captions and CSS themes run in the shared build layer, so the CLI and local Web Workbench produce the exact same output.

## Send a draft

Add an account, then run a side-effect-free preflight:

```sh
fafa account add --id main --name Main --app-id wx123 --app-secret-env WECHAT_APP_SECRET
fafa --project . draft push article.md --account main --dry-run
```

Review the article, account, upload count and action. Removing `--dry-run` still requires explicit confirmation. `draft push` creates or updates a draft; FaFa has no command for final WeChat publication.

Next, read [Local Persistent Web Workbench](./web-workbench), [Content directories](./content-library), [Markdown and rich content](./markdown), or [Project configuration](../reference/configuration).
