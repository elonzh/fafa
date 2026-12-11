# Troubleshooting

## An article is missing

- Confirm that the Markdown file is inside a `contentDirs` root and has a non-empty `title` in front matter (automatic discovery skips dot-prefixed hidden entries).
- Check root `.gitignore`; ignored files are absent from automatic discovery, yet remain readable when explicitly specified inside `contentDirs`.
- `contentDirs` cannot contain missing, duplicate, overlapping, or out-of-project paths.

## An image, theme, or embed fails

- Local assets and custom `.css` themes must stay inside the project root (including canonical symlink checks); remote images must use publicly routable HTTPS (private/loopback networks are blocked).
- Check filename case, Obsidian wikilink targets, and block IDs.
- Raw HTML, unsafe URLs, and WeChat-incompatible CSS (any `url()`, `@import`, `@media`, `position: fixed|absolute|sticky`, `display: grid`, etc.) are intentionally rejected.
- If an article defines neither `cover` nor any body/generated images, validation fails due to a missing cover.

## Highlighting or diagrams fail

Shiki uses Oniguruma/WASM. An `Invalid flags` regression after dependency updates usually means the JavaScript regex engine was restored. Mermaid and LaTeX must become static PNG files; stop a draft write immediately if final HTML contains their source, `<script>`, or `<svg>`.

## WeChat API or draft delivery fails

- Run `fafa account probe <id>` first to test `access_token` retrieval, IP allowlist, and read-only draft listing (note that `probe` tests read endpoints only and does not prove write or asset-upload permissions).
- Body images (including Mermaid, LaTeX, and Mini Program card covers) use `/cgi-bin/media/uploadimg`; only draft covers use permanent media.
- `draft push --dry-run` does not call WeChat; real writes require explicit confirmation or `--confirm-hash <buildHash>`. If a push fails mid-flight, already-uploaded assets are cached for reuse, while an incomplete draft write is never recorded as a succeeded receipt and file locking prevents concurrent duplicate draft creation.

## Local Web Workbench & packaging

- Use `fafa service status` and `fafa service logs` to inspect the background daemon. Once running, open `http://127.0.0.1:47890` directly in any local browser.
- To print only a direct URL for scripts or terminals, run `fafa ui . --print-url` (do not use `--no-open`, which only skips launching a browser and may still block in the foreground when no service is running).
- Use `task cli:verify` to build and offline-verify the `@elonzh/fafa` npm package including the bundled Web Workbench assets.
