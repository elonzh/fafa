# Installation

## CLI & bundled Web Workbench (npm)

For everyday use, install globally via npm (requires **Node.js 22.12 or newer**; the latest Node.js 22 maintenance release is recommended):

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

# If you installed the user-level background service, uninstall it first
fafa service uninstall
npm uninstall -g @elonzh/fafa
```

### From source (development)

To run from source during repository development, use Node.js 22.13+, pnpm 11, and Task:

```sh
pnpm install
task dev:install:cli
fafa --version
```

`task dev:install:cli` builds the CLI and bundled Web Workbench static assets in a single topological workspace build, then symlinks `apps/cli/dist/bin.js` to `~/.local/bin/fafa` (refusing to overwrite an existing file or foreign symlink). Add `~/.local/bin` to `PATH`; remove the link with `task dev:uninstall:cli`. Without installing the link, run `task cli:build` first and then use `pnpm fafa`.

## User directory (`<FAFA_HOME>`)

FaFa stores cross-project accounts, the multi-library registry, token caches, and managed browser runtimes under a user-level directory rather than any project Git repository. Resolution precedence:

1. Global flag `--home <path>`
2. Environment variable `FAFA_HOME`
3. Platform default:
   - **macOS**: `~/Library/Application Support/fafa`
   - **Linux / Windows**: `~/.config/fafa`

## Local Persistent Web Workbench

Once `@elonzh/fafa` is installed, enable the user-level background service (listening on `http://127.0.0.1:47890` by default):

```sh
fafa service install
fafa ui
```

See the [Local Persistent Web Workbench guide](./web-workbench) for user-session startup details, multi-library management, live editor sync, PWA window installation, and Orca collaboration.

## Agent Skills (optional)

The `@elonzh/fafa` npm package contains the CLI and Web Workbench only; Agent Skills are installed separately from the repository `skills/` directory:

- `fafa`: orchestrates article discovery, validation, theme/code-theme/caption configuration, exports, and WeChat draft workflows;
- `creating-fafa-themes`: creates, revises, and reviews CSS themes, requiring actual visual inspection of day/night PNGs at 390 and 760 CSS pixels on both standard fixtures and real articles.

Both skills execute through the local `fafa` CLI. Install `@elonzh/fafa` first and make sure `fafa --version` works on your `PATH`.

### Install via `skills` CLI (recommended)

Use the open Agent Skills CLI to install directly from GitHub (works with Codex, Claude Code, Cursor, and other compatible agents; note that the third-party `skills` CLI may require a recent Node.js 22 release):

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
