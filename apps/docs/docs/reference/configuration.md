# 项目配置

配置文件名为 `fafa.config.yaml`，位于项目根目录。

```yaml
version: 1
contentDirs:
  - content
  - notes/public
defaults:
  theme: default
  codeTheme: github-light
  imageCaption: none
  author: 作者名
```

| 字段                    | 必填 | 默认值         | 说明                                   |
| ----------------------- | ---- | -------------- | -------------------------------------- |
| `version`               | 是   | —              | 当前只接受 `1`                         |
| `contentDirs`           | 否   | `['.']`        | 一个或多个项目内相对目录，递归发现文章 |
| `defaults.theme`        | 否   | `default`      | 内置主题 ID 或项目内 CSS 路径          |
| `defaults.codeTheme`    | 否   | `github-light` | Shiki 主题 ID                          |
| `defaults.imageCaption` | 否   | `none`         | 图片图注策略                           |
| `defaults.author`       | 否   | —              | 文章未声明作者时使用                   |

省略 `contentDirs` 时，当前目录就是配置文件所在目录。目录必须存在、不得越界、不得重复或互相嵌套。配置根目录的 `.gitignore` 过滤自动发现和监听；显式指定的项目内 Markdown 或素材仍允许处理。

运行时状态固定写入 `.fafa/`，账号凭据写入用户级 FaFa home，不得把 AppSecret 写进配置或 front matter。
