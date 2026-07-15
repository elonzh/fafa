---
name: fafa
description: 使用 FaFa CLI 发现、校验、渲染和预览本地 Markdown 或 Obsidian vault 文章，并将文章与图片安全投递到已配置的微信公众号草稿。适用于 FaFa 项目、fafa.config.yaml、platform.wechat 账号平台稿、Obsidian 笔记与块嵌入、微信公众号草稿自动化，以及把 Markdown 转换成微信兼容 HTML 的任务。本技能绝不正式发布，也不重复实现渲染规则。
---

# 发发

只把 `fafa` CLI 作为执行层。始终以 Markdown 和本地素材为权威来源；不得通过直接编辑平台 HTML 或远端草稿来代替修改源文件。

## 工作流程

1. 查找 `fafa.config.yaml` 以定位项目。运行 `fafa --version`；如果命令不可用，停止操作并说明安装方式。
2. 当文章路径不明确时，运行 `fafa --json --project <root> articles` 发现文章。
3. 创建或修改 Markdown、平台稿 sidecar 或图片后，运行：

   ```sh
   fafa --json --project <root> check <article> --account <account-id>
   ```

4. 修复源文件诊断并重复运行 `check`，直至命令成功退出。把 stdout 中的 JSON 作为协议结果，把 stderr 作为面向人的诊断信息。
5. 在用户要求预览时或投递草稿前生成本地 HTML 预览：

   ```sh
   fafa --json --project <root> render <article> --account <account-id>
   ```

6. 在任何远端操作前，生成一份无远端副作用的计划：

   ```sh
   fafa --json --project <root> draft push <article> --account <account-id> --dry-run
   ```

7. 仅当用户明确要求创建或更新平台草稿时，才运行真实投递命令：

   ```sh
   fafa --json --project <root> draft push <article> --account <account-id>
   ```

8. 报告返回的操作 ID、动作、账号、草稿 media ID 和构建哈希。不得声称文章已经发布；用户必须在微信公众号后台审核并手动发布。

## 源文件约定

- 允许使用文章目录中的 `index.md` 与 `platform.wechat.<account-id>.yaml`，也允许使用 Obsidian 普通笔记 `<name>.md` 与同目录的 `<name>.wechat.<account-id>.yaml`。
- 把账号专属的标题、作者、摘要、封面、评论设置、原文链接和主题写入对应的平台稿 sidecar。
- 图片使用项目内相对路径或 HTTPS 来源。不得在 Markdown 中将其替换为临时微信 URL。
- 从 stdin 校验或渲染 Markdown 时，把 `-` 作为文章参数，并始终提供 `--base-dir`，使相对素材和平台稿 sidecar 能够确定性解析。
- 使用 `![[note]]`、`![[note#heading]]` 或 `![[note#^block-id]]` 引用共享片段。让 FaFa 负责展开、路径校验和循环检测，不要预先复制片段内容。
- Obsidian 普通内部链接在微信中不能跳转到本地笔记；保留有意义的别名文字，并在需要外部跳转时改用标准 HTTPS 链接。

## 安全与恢复

- 不存在 `publish` 命令或公开发布能力。不得寻找隐藏参数，也不得直接调用微信正式发布接口。
- `check` 和 `render` 完全离线；`draft push --dry-run` 不执行任何远端调用。
- 重复投递时，只更新发发先前记录的草稿。不得在更新失败后静默创建第二份草稿来规避错误。
- 退出码 `2` 表示用法或本地配置错误，`3` 表示校验失败或输入已过期，`4` 表示凭据问题，`5` 表示微信投递失败。根据 JSON 错误码和详细信息执行具体修复。
- 使用 `fafa account add --app-secret-env <name>` 配置账号；AppID 与 AppSecret 写入 FaFa 用户配置文件，绝不能写入内容库、源文稿或平台稿 sidecar，也不得通过 CLI JSON 结果输出。
