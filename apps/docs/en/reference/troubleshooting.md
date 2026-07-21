# Troubleshooting

## An article is missing

Confirm that the Markdown is inside a `contentDirs` root and has non-empty `title` front matter. Check root `.gitignore`; ignored files are absent from automatic discovery but remain available when explicitly specified. Roots cannot be missing, overlapping or outside the project.

## An image or embed fails

Local assets must stay inside the project and remote assets must use HTTPS. Check filename case, Obsidian wikilink targets and block IDs. Raw HTML, unsafe URLs and external CSS resources are intentionally rejected.

## Highlighting or diagrams fail

Shiki must use Oniguruma/WASM. An `Invalid flags` regression after dependency work usually means the JavaScript regex engine was restored. Mermaid and LaTeX must become static PNG files; stop a draft write if final HTML contains their source, `<script>` or `<svg>`.

## WeChat rejects a request

Run `fafa account probe <id>` to test the token, permissions and IP allowlist without changing drafts. Body images use `/cgi-bin/media/uploadimg`; only covers use permanent media. `draft push --dry-run` is the safe preflight.

Use `task desktop:verify` for the macOS bundle and `task vscode:verify` for the current-platform VSIX. Public Mac releases must also pass signing and notarization checks.
