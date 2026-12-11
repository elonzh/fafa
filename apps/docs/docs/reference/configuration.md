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
miniprograms:
  shop:
    appId: wx1234567890abcdef
    nickname: 示例商店
    path: pages/index/index
    fallbackUrl: https://example.com/shop
    serviceType: 0
```

| 字段                               | 必填 | 默认值          | 说明                                                                   |
| ---------------------------------- | ---- | --------------- | ---------------------------------------------------------------------- |
| `version`                          | 是   | —               | 当前只接受 `1`                                                         |
| `contentDirs`                      | 否   | `['.']`         | 一个或多个项目内相对目录，递归发现文章                                 |
| `defaults.theme`                   | 否   | `default`       | 内置主题 ID 或项目内 `.css` 相对路径                                   |
| `defaults.codeTheme`               | 否   | `github-light`  | FaFa 支持的 Shiki 主题 ID（通过 `fafa options` 查看）                  |
| `defaults.imageCaption`            | 否   | `none`          | 图片图注策略                                                           |
| `defaults.author`                  | 否   | —               | 文章未声明作者时使用                                                   |
| `miniprograms`                     | 否   | `{}`            | 项目级微信小程序别名映射（键名须为字母/数字/`-`/`_`）                  |
| `miniprograms.<alias>.appId`       | 是   | —               | 已关联微信小程序的 `AppID`（如 `wx1234567890abcdef`）                  |
| `miniprograms.<alias>.nickname`    | 否   | —               | 小程序展示名称，用于预览卡片与 `data-miniprogram-nickname`             |
| `miniprograms.<alias>.path`        | 否   | —               | 默认页面路径，文章未指定路径或仅写 `?query` 时生效                     |
| `miniprograms.<alias>.fallbackUrl` | 否   | —               | 低版本客户端降级 HTTPS 链接（仅文字/图片链接 `href` 使用，卡片不使用） |
| `miniprograms.<alias>.serviceType` | 否   | `0`（渲染缺省） | 小程序版本类型：`0` 正式版、`1` 开发版、`2` 体验版                     |

省略 `contentDirs` 时，当前目录就是配置文件所在目录。目录必须存在、不得越界、不得重复或互相嵌套。配置根目录的 `.gitignore` 过滤自动发现和文件监听；显式指定的文章仍须位于 `contentDirs` 内，而项目内的共享素材与嵌入片段可放在 `contentDirs` 之外（但不得越出项目根）。

运行时状态固定写入 `.fafa/`，账号凭据写入用户级 `<FAFA_HOME>`，不得把 `AppSecret` 写进配置或 front matter。
