# Obsidian workflow

An Obsidian vault can be a FaFa project without copying notes into a separate library. Put `fafa.config.yaml` at the vault root and omit `contentDirs` to discover articles recursively.

## Embedded content

FaFa supports whole-note, heading, block and image embeds:

```md
![[Shared/Introduction]]
![[Shared/Introduction#Background]]
![[Shared/Introduction#^important]]
![[assets/diagram.png|Flow diagram]]
```

Embedded notes and images participate in the build hash, so a dependency change invalidates an older preflight. When previewing an article in the local Web Workbench, saving an embedded shared note also hot-refreshes the open host article preview. Ordinary internal links degrade to readable text instead of leaking `obsidian://` or vault-relative URLs.

## Recommendations

- Articles must declare a non-empty `title` in front matter; ordinary shared notes without it are not automatically discovered as articles.
- Use root `.gitignore` to hide templates, private folders, or scratch drafts; ignored files do not trigger file watching, but can still be read when explicitly embedded or passed to the CLI.
- Image and embed paths may never escape the project root (including canonical symlink checks).

The bundled `examples/obsidian-vault` covers ordinary notes, shared blocks, and image embeds for offline testing; quote paths that contain spaces or non-ASCII characters (for example `"文章/Obsidian 示例.md"`).
