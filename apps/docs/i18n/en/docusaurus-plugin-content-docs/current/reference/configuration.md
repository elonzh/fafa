# Project configuration

`fafa.config.yaml` sits at the project root:

```yaml
version: 1
contentDirs:
  - content
  - notes/public
defaults:
  theme: default
  codeTheme: github-light
  imageCaption: none
  author: Author name
```

| Field                   | Required | Default        | Meaning                                  |
| ----------------------- | -------- | -------------- | ---------------------------------------- |
| `version`               | yes      | —              | currently only `1`                       |
| `contentDirs`           | no       | `['.']`        | recursive project-relative content roots |
| `defaults.theme`        | no       | `default`      | preset ID or project-local CSS path      |
| `defaults.codeTheme`    | no       | `github-light` | Shiki theme ID                           |
| `defaults.imageCaption` | no       | `none`         | image-caption policy                     |
| `defaults.author`       | no       | —              | fallback author                          |

When `contentDirs` is omitted, the current directory is the configuration directory. Roots must exist and cannot escape, duplicate or contain one another. Root `.gitignore` rules apply to discovery and watching; an explicitly specified project-local Markdown file or asset is still allowed.

Runtime state stays under `.fafa/`. Account secrets belong to the user-level FaFa home and must never be stored in configuration or front matter.
