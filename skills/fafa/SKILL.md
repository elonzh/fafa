---
name: fafa
description: 使用 FaFa CLI 管理预置或项目 CSS 主题，发现、校验、渲染和预览以 front matter 配置元信息的本地 Markdown 或 Obsidian vault 文章，并将文章与图片安全投递到已配置的微信公众号草稿。适用于 FaFa 项目、fafa.config.yaml、文章 front matter、主题 CSS、Obsidian 笔记与块嵌入、微信公众号草稿自动化，以及把 Markdown 转换成微信兼容 HTML 的任务。本技能绝不正式发布，也不重复实现 CSS 内联或渲染规则。
---

# 发发

只把 `fafa` CLI 作为执行层。始终以 Markdown 和本地素材为权威来源；不得通过直接编辑平台 HTML 或远端草稿来代替修改源文件。

## 工作流程

1. 查找 `fafa.config.yaml` 以定位项目。运行 `fafa --version`；如果命令不可用，停止操作并说明安装方式。
2. 当文章路径不明确时，运行 `fafa --json --project <root> articles` 发现文章。
3. 当用户需要选择或自定义主题时，先查看预置主题，再设置预置 ID 或项目内 CSS 文件：

   ```sh
   fafa --json theme list
   fafa --json --project <root> theme set --preset <theme-id>
   fafa --json --project <root> theme set --file <project-theme.css>
   ```

4. 创建或修改 Markdown front matter、正文、图片或主题 CSS 后，运行：

   ```sh
   fafa --json --project <root> check <article>
   ```

5. 修复源文件诊断并重复运行 `check`，直至命令成功退出。把 stdout 中的 JSON 作为协议结果，把 stderr 作为面向人的诊断信息。
6. 在用户要求预览时或投递草稿前生成本地 HTML 预览：

   ```sh
   fafa --json --project <root> render <article>
   ```

7. 在任何远端操作前，生成一份无远端副作用的计划：

   ```sh
   fafa --json --project <root> draft push <article> --account <account-id> --dry-run
   ```

8. 仅当用户明确要求创建或更新平台草稿时，才运行真实投递命令：

   ```sh
   fafa --json --project <root> draft push <article> --account <account-id>
   ```

9. 报告返回的操作 ID、动作、账号、草稿 media ID 和构建哈希。不得声称文章已经发布；用户必须在微信公众号后台审核并手动发布。

## 源文件约定

- 每篇源文稿都是普通笔记 `<name>.md`；在 front matter 声明非空 `title` 后才是可投递文章，不要创建同名 sidecar 或其它文章结构。
- 把标题、作者、摘要、封面、评论设置、原文链接和单篇主题写入该 Markdown 的 front matter。文章元信息必须与账号无关，不得写入 `account`、`accountId` 或 `accounts`。
- 账号只在 `draft push --account <account-id>` 时选择；同一篇文章投递到不同账号时必须复用同一份正文和文章元信息。
- 项目默认主题由 `theme set` 写入 `fafa.config.yaml`。自定义主题必须是项目内 CSS 文件；让 FaFa 负责级联、变量解析、全内联和微信兼容校验，不要把临时 class 或 `<style>` 手工写入 Markdown。
- 图片使用项目内相对路径或 HTTPS 来源。不得在 Markdown 中将其替换为临时微信 URL。
- 从 stdin 校验或渲染 Markdown 时，把 `-` 作为文章参数，并用 `--source-path` 指向已有源文稿，使相对素材和文章身份能够确定性解析；stdin 内容必须包含完整 front matter。
- 使用 `![[note]]`、`![[note#heading]]` 或 `![[note#^block-id]]` 引用共享片段。让 FaFa 负责展开、路径校验和循环检测，不要预先复制片段内容。
- Obsidian 普通内部链接在微信中不能跳转到本地笔记；保留有意义的别名文字，并在需要外部跳转时改用标准 HTTPS 链接。

## 安全与恢复

- 不存在 `publish` 命令或公开发布能力。不得寻找隐藏参数，也不得直接调用微信正式发布接口。
- `check` 和 `render` 完全离线；`draft push --dry-run` 不执行任何远端调用。
- 重复投递时，只更新发发先前记录的草稿。不得在更新失败后静默创建第二份草稿来规避错误。
- 退出码 `2` 表示用法或本地配置错误，`3` 表示校验失败或输入已过期，`4` 表示凭据问题，`5` 表示微信投递失败。根据 JSON 错误码和详细信息执行具体修复。
- 使用 `fafa account add --app-secret-env <name>` 配置账号；AppID 与 AppSecret 写入 FaFa 用户配置文件，绝不能写入内容库或源文稿 front matter，也不得通过 CLI JSON 结果输出。
