# 内容目录

FaFa 不把文章正文存进独立数据库。每个项目的权威边界是 `fafa.config.yaml` 所在目录；本地 Web 工作台仅在用户目录 `<FAFA_HOME>/libraries.json` 登记多个本地内容库路径，并为每个内容库维护独立运行时与监听器。

## 一个或多个目录

```yaml
version: 1
contentDirs:
  - articles
  - notes/public
```

每个目录必须是项目内存在的相对目录，不能重复、互相嵌套或越过项目边界（包含符号链接真实路径校验）。FaFa 会递归发现 Markdown，因此文章不需要直接放在目录根部。

省略 `contentDirs` 时，默认值是当前配置文件所在目录：

```yaml
version: 1
defaults:
  theme: default
```

## 自动发现与 `.gitignore`

- **文章发现条件**：自动发现递归扫描 `contentDirs` 下的 Markdown 文件，跳过以 `.` 开头的隐藏目录/文件以及 `node_modules`、`dist`、`out`、`release`、`coverage`、`.fafa` 等生成目录；只将 front matter 中包含非空 `title` 的文件收入文章列表（其余完整字段约束在构建校验阶段检查）。
- **`.gitignore` 过滤**：如果配置文件所在目录存在 `.gitignore`，文章自动发现与本地 Web 工作台的文件变化监听都会遵循其规则。
- **显式指定规则**：被 `.gitignore` 忽略的 Markdown 不会出现在自动发现或内容树中，但通过 CLI 或文稿引用显式指定时仍允许处理——前提是显式文章仍须位于某个 `contentDirs` 内；而项目内的共享素材与 Obsidian 嵌入片段允许放在 `contentDirs` 之外，只需保持在项目根目录边界内。

## 本地状态（`.fafa/`）

`.fafa/` 属于运行时目录而非内容权威来源，必须保持在 Git 忽略范围内，但其中两类文件的清理影响不同：

- **可随时删除并重建**：`.fafa/previews/`（CLI 离线预览）、`.fafa/exports/`（默认导出文件）与临时构建产物；
- **关联远端草稿身份的状态文件**：`.fafa/state.json` 保存了每个公众号（按真实 `appId` 隔离）的草稿 `media_id` 回执、素材上传哈希缓存与本地操作记录。如果删除或迁移时未保留 `.fafa/state.json`，FaFa 不会自动反向找回微信后台的旧草稿，下一次投递将按新文章创建一份新草稿。需要在新机器上继续原位更新同一草稿时，请同步保留该项目的 `.fafa/state.json`。
