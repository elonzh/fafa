# Obsidian workflow

An Obsidian vault can be a FaFa project without copying notes into a separate library. Put `fafa.config.yaml` at the vault root and omit `contentDirs` to discover articles recursively.

FaFa supports whole-note, heading, block and image embeds:

```md
![[Shared/Introduction]]
![[Shared/Introduction#Background]]
![[Shared/Introduction#^important]]
![[assets/diagram.png|Flow diagram]]
```

Embedded notes and images participate in the build hash, so a dependency change invalidates an older preflight. Ordinary internal links degrade to readable text instead of leaking `obsidian://` or vault-relative URLs.

Articles need `title` front matter; ordinary notes without it are not discovered as articles. `.gitignore` can hide templates or private folders, while explicit project-local selection remains possible. Paths may never escape the project.

The bundled `examples/obsidian-vault` covers ordinary notes, shared blocks, and image embeds for offline testing.
