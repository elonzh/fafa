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
miniprograms:
  shop:
    appId: wx1234567890abcdef
    nickname: Demo Store
    path: pages/index/index
    fallbackUrl: https://example.com/shop
    serviceType: 0
```

| Field                              | Required | Default              | Meaning                                                                            |
| ---------------------------------- | -------- | -------------------- | ---------------------------------------------------------------------------------- |
| `version`                          | yes      | —                    | currently only `1`                                                                 |
| `contentDirs`                      | no       | `['.']`              | recursive project-relative content roots                                           |
| `defaults.theme`                   | no       | `default`            | preset ID or project-local `.css` path                                             |
| `defaults.codeTheme`               | no       | `github-light`       | supported Shiki theme ID (see `fafa options`)                                      |
| `defaults.imageCaption`            | no       | `none`               | image-caption policy                                                               |
| `defaults.author`                  | no       | —                    | fallback author                                                                    |
| `miniprograms`                     | no       | `{}`                 | project-level WeChat Mini Program aliases (alphanumeric/`-`/`_` keys)              |
| `miniprograms.<alias>.appId`       | yes      | —                    | linked WeChat Mini Program `AppID` (e.g. `wx1234567890abcdef`)                     |
| `miniprograms.<alias>.nickname`    | no       | —                    | display name for preview cards and `data-miniprogram-nickname`                     |
| `miniprograms.<alias>.path`        | no       | —                    | default page path when omitted or when only `?query` is passed                     |
| `miniprograms.<alias>.fallbackUrl` | no       | —                    | HTTPS fallback `href` for legacy clients on text and image links (unused by cards) |
| `miniprograms.<alias>.serviceType` | no       | `0` (at render time) | release channel: `0` release, `1` develop, `2` trial                               |

When `contentDirs` is omitted, the current directory is the configuration directory. Roots must exist and cannot escape, duplicate or contain one another. Root `.gitignore` rules apply to discovery and watching; explicitly specified articles must still reside inside `contentDirs`, while shared project assets and embedded notes may live outside `contentDirs` as long as they stay within the project root.

Runtime state stays under `.fafa/`. Account secrets belong to the user-level `<FAFA_HOME>` and must never be stored in configuration or front matter.
