---
name: fafa
description: Use the fafa CLI to discover, validate, render, preview, and safely deliver local Markdown articles and images to a configured WeChat Official Account draft. Trigger for fafa projects, fafa.config.yaml, platform.wechat account variants, WeChat draft automation, or requests to turn a Markdown article into WeChat-compatible HTML. This skill never publishes publicly and does not reimplement renderer rules.
---

# Fafa

Use the `fafa` CLI as the only execution layer. Keep Markdown and local assets authoritative; never edit platform HTML or remote drafts as a substitute for changing the source files.

## Workflow

1. Locate the project by finding `fafa.config.yaml`. Run `fafa --version` and stop with an installation instruction if the command is unavailable.
2. Discover articles with `fafa --json --project <root> articles` when the article path is not already clear.
3. After creating or changing Markdown, its platform sidecar, or images, run:

   ```sh
   fafa --json --project <root> check <article> --account <account-id>
   ```

4. Fix source diagnostics and repeat `check` until it exits successfully. Treat JSON on stdout as the protocol result and stderr as human-readable diagnostics.
5. Generate a local HTML preview when requested or before draft delivery:

   ```sh
   fafa --json --project <root> render <article> --account <account-id>
   ```

6. Before any remote action, produce a zero-side-effect plan:

   ```sh
   fafa --json --project <root> draft push <article> --account <account-id> --dry-run
   ```

7. Run the real command only when the user explicitly asks to create or update a platform draft:

   ```sh
   fafa --json --project <root> draft push <article> --account <account-id>
   ```

8. Report the returned operation ID, action, account, draft media ID, and build hash. Do not claim that the article was published; the user must review and publish manually in WeChat.

## Source conventions

- Each article is a directory containing `index.md` and one or more `platform.wechat.<account-id>.yaml` files.
- Put account-specific title, author, summary, cover, comments, source URL, and theme in the matching platform sidecar.
- Use project-local relative image paths or HTTPS image sources. Do not replace them with temporary WeChat URLs in Markdown.
- When checking or rendering Markdown from stdin, pass `-` as the article and always provide `--base-dir` so relative assets and the platform sidecar resolve deterministically.
- Shared-fragment syntax is intentionally unavailable in the MVP. Inline the content and explain the limitation if a diagnostic reports it.

## Safety and recovery

- There is no `publish` command or public-publishing capability. Never search for a hidden flag or call WeChat publish endpoints directly.
- `check` and `render` are offline. `draft push --dry-run` performs no remote call.
- A repeated push updates only the draft previously recorded by fafa. Never work around an update failure by silently creating a second draft.
- Exit `2` means usage or local configuration, `3` means validation or stale input, `4` means credentials, and `5` means WeChat delivery. Use the JSON error code and details for the actual remediation.
- Configure accounts with `fafa account add`; secrets belong in macOS Keychain or `FAFA_WECHAT_APP_ID` and `FAFA_WECHAT_APP_SECRET`, never in the project or article files.
