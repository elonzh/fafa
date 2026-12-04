# Installation

## CLI (npm)

For production use, install the CLI globally via npm (requires Node.js 22 or newer):

```sh
npm install -g @elonzh/fafa
fafa --version
```

You can also run a one-off invocation without a global install:

```sh
npx @elonzh/fafa --version
```

Upgrade or uninstall:

```sh
npm install -g @elonzh/fafa@latest
npm uninstall -g @elonzh/fafa
```

### From source (development)

To run the CLI from source during development, use Node.js 22, pnpm 11, and Task:

```sh
pnpm install
task dev:install:cli
fafa --version
```

`task dev:install:cli` builds the CLI and links `apps/cli/dist/bin.js` to `~/.local/bin/fafa`. Add `~/.local/bin` to `PATH`; remove the link with `task dev:uninstall:cli`. You can also use `pnpm fafa` inside the repository without installing the link.

## Agent Skills

The repository ships two Agent Skills under `skills/`:

- `fafa`: orchestrates article discovery, validation, theme/code-theme/caption configuration, exports, and WeChat draft workflows.
- `creating-fafa-themes`: creates, revises, and reviews CSS themes, requiring actual visual inspection of day/night standard-fixture PNGs at 390 and 760 CSS pixels.

Both skills execute through the local `fafa` CLI. Install `@elonzh/fafa` first and make sure `fafa --version` works on your `PATH`.

### Install via `skills` CLI (recommended)

Use the open Agent Skills CLI to install directly from GitHub (works with Codex, Claude Code, Cursor, and other compatible agents):

```sh
# Install both skills globally
npx skills add elonzh/fafa --global

# Or install a single skill
npx skills add elonzh/fafa --skill fafa --global
npx skills add elonzh/fafa --skill creating-fafa-themes --global
```

Useful options:

- `--list`: list available skills in the repository before installing;
- `-a <agent>` (for example `-a codex` or `-a claude-code`): target specific agents;
- omit `--global` to install into the current project's skills directory.

### Manual installation

Without `npx skills`, clone or download `skills/fafa` and `skills/creating-fafa-themes` from the repository and copy them into your agent's skills directory (commonly `~/.agents/skills/`):

```text
~/.agents/skills/fafa
~/.agents/skills/creating-fafa-themes
```

### Link from source (development)

Inside a cloned repository, run `task dev:install:skill` to symlink both skills into `~/.agents/skills/`; remove them with `task dev:uninstall:skill`. `task dev:install` and `task dev:uninstall` manage the development CLI and both skills together.

## VS Code extension

GitHub Actions builds and natively verifies VSIX packages across all four platforms:

- `darwin-arm64`
- `darwin-x64`
- `win32-x64`
- `linux-x64`

Install the resulting file through “Extensions: Install from VSIX...”. [GitHub Releases](https://github.com/elonzh/fafa/releases) is the authoritative channel for formal versions. A successful tag pipeline publishes all four platform VSIX files plus `SHA256SUMS`.

Build the current-platform extension from source:

```sh
pnpm install
task vscode:verify
```

The output is `release/fafa-vscode-<version>-<platform>-<arch>.vsix`. Offline `check` and `render` need neither a WeChat account nor network access.

## Orca plugin

See the [Orca plugin guide](./orca): install the CLI via `npm install -g @elonzh/fafa`, then run `orca plugin install elonzh/orca-fafa --json`.
