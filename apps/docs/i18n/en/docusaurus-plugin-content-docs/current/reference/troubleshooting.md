# Troubleshooting

## An article is missing

Confirm that the Markdown is inside a `contentDirs` root and has non-empty `title` front matter. Check root `.gitignore`; ignored files are absent from automatic discovery but remain available when explicitly specified. Roots cannot be missing, overlapping or outside the project.

## An image or embed fails

Local assets must stay inside the project and remote assets must use HTTPS. Check filename case, Obsidian wikilink targets and block IDs. Raw HTML, unsafe URLs and external CSS resources are intentionally rejected.

## Highlighting or diagrams fail

Shiki must use Oniguruma/WASM. An `Invalid flags` regression after dependency work usually means the JavaScript regex engine was restored. Mermaid and LaTeX must become static PNG files; stop a draft write if final HTML contains their source, `<script>` or `<svg>`.

## WeChat rejects a request

Run `fafa account probe <id>` to test the token, permissions and IP allowlist without changing drafts. Body images use `/cgi-bin/media/uploadimg`; only covers use permanent media. `draft push --dry-run` is the safe preflight.

## Local Web Workbench & packaging

- Use `fafa service status` and `fafa service logs` to inspect the background daemon. Once running, open `http://127.0.0.1:47890` directly in any local browser (or run `fafa ui --no-open` to print the direct URL).
- Use `task cli:verify` to build and offline-verify the `@elonzh/fafa` npm package including the bundled Web Workbench assets.
