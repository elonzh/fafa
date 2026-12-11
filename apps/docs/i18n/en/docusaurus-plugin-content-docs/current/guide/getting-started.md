# Getting started

FaFa treats Markdown, front matter and local assets as the source of truth. It generates WeChat-compatible HTML and writes only to the WeChat Official Account draft box. Final publishing remains a manual action in WeChat.

## Create a project

With **Node.js 22.12 or newer**, install `@elonzh/fafa` globally via npm and initialize a project:

```sh
npm install -g @elonzh/fafa
fafa init ./my-content
cd my-content
mkdir -p content/hello
```

`fafa init` creates `fafa.config.yaml` only. Add a cover image at `content/hello/cover.png` and a Markdown note at `content/hello.md` (an article requires a non-empty `title` in front matter plus a cover or at least one body/generated image):

```markdown
---
title: Hello FaFa
author: Author
cover: ./hello/cover.png
---

# Hello FaFa

This is my first WeChat Official Account draft.
```

> If you cloned the source repository and want to try the bundled rich example immediately, build the internal workspace packages first:
>
> ```sh
> pnpm install
> task cli:build
> pnpm fafa --project examples/getting-started articles
> pnpm fafa --project examples/getting-started check content/hello-fafa.md
> ```

`fafa.config.yaml` defines the project. When `contentDirs` is omitted, its own directory is the content root. FaFa recursively discovers Markdown files with a non-empty `title` in front matter.

## Validate, preview, and export

```sh
fafa --project . articles
fafa --project . check content/hello.md
fafa --project . render content/hello.md
fafa --project . export content/hello.md --format html
```

- When using local assets, `articles`, `check`, `render`, and `export` work completely offline. If an article references HTTPS remote images, FaFa downloads them during the build. None of these commands call WeChat APIs.
- `render` writes a self-contained preview HTML to `.fafa/previews/` by default.
- You can also run `fafa ui . --article content/hello.md` from the library root to open the local persistent Web Workbench for live preview that hot-reloads whenever you save in an external editor. Shiki, Mermaid, LaTeX, image captions and CSS themes run in the shared build layer, so the CLI and local Web Workbench produce identical output.
- Before exporting PDF (A4) or PNG long images, run `fafa browser status` to inspect available runtimes; run `fafa browser install` only if you want to download the managed Chromium runtime.

## Send a draft

Add an account by importing its `AppSecret` once from an environment variable (never stored in project Git), probe read access, and run a side-effect-free preflight:

```sh
export WECHAT_APP_SECRET='replace-me'
fafa account add --id main --name Main --app-id wx123 --app-secret-env WECHAT_APP_SECRET
unset WECHAT_APP_SECRET

fafa account probe main
fafa --project . draft push content/hello.md --account main --dry-run
```

Review the article, account, action (create or update), upload counts and `buildHash`, then perform the real write:

```sh
# Confirm interactively in a TTY terminal
fafa --project . draft push content/hello.md --account main

# Or pass the preflight buildHash explicitly in scripts / non-interactive terminals
fafa --project . draft push content/hello.md --account main --confirm-hash <buildHash>
```

The shared application layer enforces explicit confirmation and verifies that `buildHash`, target real `appId`, and action are unchanged before uploading assets or writing to the draft box. FaFa has no command for final WeChat publication.

Next, read [Local Persistent Web Workbench](./web-workbench), [Content directories](./content-library), [Markdown and rich content](./markdown), or [Project configuration](../reference/configuration).
