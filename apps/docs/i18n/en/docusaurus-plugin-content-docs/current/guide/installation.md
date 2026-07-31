# Installation

## CLI

During development, run the CLI from source with Node.js 22, pnpm 11 and Task:

```sh
pnpm install
task dev:install:cli
fafa --version
```

`task dev:install:cli` builds the CLI and links `apps/cli/dist/bin.js` to `~/.local/bin/fafa`. Add `~/.local/bin` to `PATH`; remove the link with `task dev:uninstall:cli`. You can also use `pnpm fafa` inside the repository without installing the link.

## VS Code extension

There is no formal release during the current development phase. The CNB `main` pipeline builds and executes the native verification for the `linux-x64` VSIX and stores it as a Commit build attachment. Build other targets from source on their matching operating systems:

- `darwin-arm64`
- `darwin-x64`
- `win32-x64`
- `linux-x64`

Install the resulting file through “Extensions: Install from VSIX...”. When formal publishing resumes, [CNB Releases](https://cnb.cool/elonzh/fafa/-/releases) will be the authoritative channel and must contain all four platform VSIX files plus `SHA256SUMS`.

Build the current-platform extension from source:

```sh
pnpm install
task vscode:verify
```

The output is `release/fafa-vscode-<version>-<platform>-<arch>.vsix`. Offline `check` and `render` need neither a WeChat account nor network access.

## Codex Skills

Run `task dev:install:skill` to link both repository skills:

```text
~/.agents/skills/fafa
~/.agents/skills/creating-fafa-themes
```

`fafa` handles general article, theme, export and WeChat draft workflows. `creating-fafa-themes` creates or revises themes and requires actual inspection of standard-fixture PNGs at 390 and 760 CSS pixels. Remove both links with `task dev:uninstall:skill`. `task dev:install` and `task dev:uninstall` manage the CLI and both skills together.
