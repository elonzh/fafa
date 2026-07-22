# Installation

## Desktop app

Download the DMG or ZIP for your Mac architecture from [GitHub Releases](https://github.com/elonzh/fafa/releases/latest). Formal `arm64` and `x64` artifacts are Developer ID signed and Apple-notarized. Verify downloads with the release's `SHA256SUMS` file.

`FaFa.app` contains both the GUI and CLI. They share configuration, themes and rendering code.

## VS Code extension

Install the VSIX matching your platform through “Extensions: Install from VSIX...”:

- `darwin-arm64`
- `darwin-x64`
- `win32-x64`
- `linux-x64`

Releases may also publish to Marketplace when `VSCE_PAT` is configured, but GitHub Release is the authoritative download channel.

## From source

```sh
pnpm install
pnpm check
task dev:install
```

This links the development CLI to `~/.local/bin/fafa` and the Codex Skill to `~/.agents/skills/fafa`. Use `task dev:uninstall` to remove those links. Offline `check` and `render` need neither a WeChat account nor network access.
