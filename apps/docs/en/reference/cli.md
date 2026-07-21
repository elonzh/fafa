# CLI reference

Global options are `--project <path>`, `--home <path>`, `--language <locale>` (`en` or `zh-CN`) and `--json` for the stable machine protocol.

| Command                                                | Purpose                                  |
| ------------------------------------------------------ | ---------------------------------------- |
| `fafa init [directory]`                                | initialize a project                     |
| `fafa articles`                                        | list recursively discovered articles     |
| `fafa check <article>`                                 | offline validation                       |
| `fafa render <article> [--out <path>]`                 | create an offline preview                |
| `fafa theme list/set`                                  | inspect or set a CSS theme               |
| `fafa code-theme list/set`                             | inspect or set a Shiki theme             |
| `fafa image-caption list/set`                          | inspect or set `imageCaption`            |
| `fafa draft push <article> --account <id> [--dry-run]` | preflight or write a draft               |
| `fafa operations [--limit <number>]`                   | inspect local operation history          |
| `fafa account add/list/remove/probe`                   | manage accounts and probe without writes |

Input from stdin requires `--source-path` so relative assets and Obsidian embeds have an existing note identity. `draft push --dry-run` is a side-effect-free preflight. A real write requires explicit confirmation and only reaches the draft box.
