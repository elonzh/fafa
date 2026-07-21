# CLI 参考

全局选项：

```text
--project <path>   指定含 fafa.config.yaml 的项目
--home <path>      覆盖用户级配置与凭据目录
--language <locale>  en 或 zh-CN
--json             输出稳定 JSON 协议
```

常用命令：

| 命令                                                   | 作用                       |
| ------------------------------------------------------ | -------------------------- |
| `fafa init [directory]`                                | 初始化项目                 |
| `fafa articles`                                        | 列出递归发现的文章         |
| `fafa check <article>`                                 | 离线校验                   |
| `fafa render <article> [--out <path>]`                 | 生成离线预览               |
| `fafa theme list/set`                                  | 查看或设置 CSS 主题        |
| `fafa code-theme list/set`                             | 查看或设置 Shiki 主题      |
| `fafa image-caption list/set`                          | 查看或设置 `imageCaption`  |
| `fafa draft push <article> --account <id> [--dry-run]` | 预检或投递草稿             |
| `fafa operations [--limit <number>]`                   | 查看本地操作记录           |
| `fafa account add/list/remove/probe`                   | 管理账号并无副作用探测接口 |

从标准输入校验或渲染时必须提供 `--source-path`，让 Obsidian 嵌入和相对素材具有明确的现有笔记身份。`draft push --dry-run` 不调用远端写接口；真实投递需要明确确认并只写入草稿箱。
