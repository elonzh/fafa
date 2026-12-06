---
name: fafa
description: 使用 FaFa CLI 管理预置或项目 CSS 主题、Shiki 代码主题与图片图注，发现、校验、渲染和预览包含 Markdown、LaTeX 公式、Obsidian 嵌入或 Mermaid 图表的本地文章，并将文章与图片安全投递到已配置的微信公众号草稿。适用于 FaFa 项目、fafa.config.yaml、文章 front matter、主题 CSS、代码高亮、图片图注、LaTeX、Mermaid、Obsidian 笔记与块嵌入、微信公众号草稿自动化，以及把 Markdown 转换成微信兼容 HTML 的任务。本技能绝不正式发布，也不重复实现 CSS 内联或渲染规则。
---

# 发发

只把 `fafa` CLI 作为执行层。始终以 Markdown 和本地素材为权威来源；不得通过直接编辑平台 HTML 或远端草稿来代替修改源文件。

## 工作流程

1. 查找 `fafa.config.yaml` 以定位项目。运行 `fafa --version`；如果命令不可用，停止操作并说明安装方式。
   需要固定 CLI 人类可读输出语言时使用全局参数 `--language en` 或 `--language zh-CN`；不要据此修改文章语言或 front matter。
2. 当文章路径不明确时，运行 `fafa --json --project <root> articles` 发现文章。
3. 当用户需要选择或自定义主题时，先查看预置主题，再设置预置 ID 或项目内 CSS 文件：

   ```sh
   fafa --json theme list
   fafa --json --project <root> theme set --preset <theme-id>
   fafa --json --project <root> theme set --file <project-theme.css>
   ```

4. 当用户需要选择代码高亮主题时，先查看 Shiki 预置主题，再设置项目默认值；单篇覆盖写入文章 `codeTheme` front matter：

   ```sh
   fafa --json code-theme list
   fafa --json --project <root> code-theme set --preset <code-theme-id>
   ```

5. 当用户需要图片图注时，先查看支持的模式，再设置项目默认值；单篇覆盖写入文章 `imageCaption` front matter：

   ```sh
   fafa --json image-caption list
   fafa --json --project <root> image-caption set --mode <caption-mode>
   ```

6. 创建或修改 Markdown front matter、正文、图片或主题 CSS 后，运行：

   ```sh
   fafa --json --project <root> check <article>
   ```

7. 修复源文件诊断并重复运行 `check`，直至命令成功退出。把 stdout 中的 JSON 作为协议结果，把 stderr 作为面向人的诊断信息。
8. 在用户要求预览时或投递草稿前生成本地 HTML 预览，或获取本地常驻 Web 工作台的内容库/文章直达链接（支持保存后自动热刷新）：

   ```sh
   fafa --json --project <root> render <article>
   # 获取内容库或指定文章直达链接（--print-url 不阻塞前台，也不弹出系统浏览器）
   fafa --json ui <root> --print-url
   fafa --json ui <root> --article <article> --print-url
   fafa --json ui <root> --article <article> --tab deliver --print-url
   ```

   读取返回 JSON 中的 `data.running` 与 `data.launchUrl`：
   - 若 `data.running` 为 `false`：先确认本地常驻服务可用（`data.serviceInstalled` 为 `true` 时执行 `fafa --json service start`；未安装时可引导或按需执行 `fafa --json service install`，或后台启动 `fafa ui --foreground --no-open`），再重新运行 `--print-url` 确认 `data.running === true`。
   - 若 `data.running` 为 `true`：优先使用宿主环境的内嵌浏览器打开 `data.launchUrl`（例如在 Orca 环境中执行 `orca tab create --url "<launchUrl>" --focus` 打开工作区内新浏览器标签页），使外部编辑保存与实时微信排版同步；若无宿主内嵌浏览器，直接将 `data.launchUrl` 提供给用户，或在终端省略 `--print-url` 用系统默认浏览器打开。

9. 当用户要求导出 HTML、PDF 或 PNG 时，先确认第 6 步的 `check` 已通过，再使用共享构建结果导出：

   ```sh
   fafa --json --project <root> export <article> --format html
   fafa --json --project <root> export <article> --format pdf --out <output.pdf>
   fafa --json --project <root> export <article> --format png --width 390 --out <output.png>
   fafa --json --project <root> export <article> --format png --appearance night
   ```

   `--appearance day|night` 是一次性导出选项，默认 `day`。夜间导出只把外层画布切为
   深色并保留浅色内容面及文章原始颜色；不得把该选择写入 front matter、项目配置或草稿。
   未指定输出路径时，夜间文件名使用 `<文章 ID>-night.<格式>`。
   HTML 不需要浏览器。PDF 或 PNG 返回 `BROWSER_NOT_FOUND` 时，先运行
   `fafa --json browser status`；只有用户明确要求下载受管理运行时时，才运行
   `fafa --json browser install`。也可使用 `--browser-path <path>` 指定现有浏览器。

10. 在任何远端操作前，生成一份无远端副作用的计划：

```sh
fafa --json --project <root> draft push <article> --account <account-id> --dry-run
```

11. 仅当用户明确要求创建或更新平台草稿时，才运行真实投递命令：

    ```sh
    fafa --json --project <root> draft push <article> --account <account-id>
    ```

12. 报告返回的操作 ID、动作、账号、草稿 media ID 和构建哈希。不得声称文章已经发布；用户必须在微信公众号后台审核并手动发布。

## 源文件约定

- `contentDirs` 可配置多个项目内内容目录，每个目录递归发现 Markdown；字段缺失时默认使用 `fafa.config.yaml` 所在目录。根目录 `.gitignore` 只过滤自动发现、本地 Web 工作台内容树和本地变化刷新，不阻止显式指定的文章或素材。
- 每篇源文稿都是普通笔记 `<name>.md`；在 front matter 声明非空 `title` 后才是可投递文章，不要创建同名 sidecar 或其它文章结构。
- 把标题、作者、摘要、封面、评论设置、原文链接和单篇主题写入该 Markdown 的 front matter。文章元信息必须与账号无关，不得写入 `account`、`accountId` 或 `accounts`。
- 账号只在 `draft push --account <account-id>` 时选择；同一篇文章投递到不同账号时必须复用同一份正文和文章元信息。
- 项目默认主题由 `theme set` 写入 `fafa.config.yaml`。自定义主题必须是项目内 CSS 文件；让 FaFa 负责级联、变量解析、全内联和微信兼容校验，不要把临时 class 或 `<style>` 手工写入 Markdown。
- 代码高亮主题由 `code-theme set` 写入项目默认值，文章可用 `codeTheme` 覆盖。带语言标识的代码围栏交给 Shiki；不要手写高亮 HTML 或 token 样式。
- 图片图注由 `image-caption set` 写入项目默认值，文章可用 `imageCaption` 覆盖。使用 Markdown 的 alt、title 或文件名作为来源；不要在正文中手写模拟图注的 HTML。
- 使用 ` ```mermaid ` 围栏描述图表。FaFa 会离线生成静态图片并走正常素材管线；不要在正文中加入 Mermaid 脚本、远程渲染服务或内嵌 SVG。
- 使用 `$...$` 书写行内 LaTeX 公式，使用独占一段的 `$$...$$` 书写块级公式。FaFa 会用受限 MathJax 组件离线生成静态图片并走正常素材管线；不要在正文中加入 MathJax 脚本、外部公式服务、`\require` 或手工生成的公式 HTML/SVG。
- 图片使用项目内相对路径或 HTTPS 来源。不得在 Markdown 中将其替换为临时微信 URL。
- 草稿投递时让 FaFa 将正文图片上传到微信图文图片接口，只把封面写入永久素材库；不要为了取得正文 URL 而预先创建永久图片素材。
- 从 stdin 校验、渲染或导出 Markdown 时，把 `-` 作为文章参数，并用 `--source-path` 指向已有源文稿，使相对素材和文章身份能够确定性解析；stdin 内容必须包含完整 front matter。
- 使用 `![[note]]`、`![[note#heading]]` 或 `![[note#^block-id]]` 引用共享片段。让 FaFa 负责展开、路径校验和循环检测，不要预先复制片段内容。
- Obsidian 普通内部链接在微信中不能跳转到本地笔记；保留有意义的别名文字，并在需要外部跳转时改用标准 HTTPS 链接。

## 安全与恢复

- 不存在 `publish` 命令或公开发布能力。不得寻找隐藏参数，也不得直接调用微信正式发布接口。
- `--language` 只本地化帮助、提示和展示名称；自动化仍以稳定的 JSON `command`、代码、ID 和引用字段为准。
- HTML 导出不需要浏览器；PDF 与 PNG 只使用显式路径、匹配版本的 FaFa 受管理运行时或系统 Chrome/Edge。FaFa 不捆绑 Chromium，也不得在导出时自动下载。
- `check` 和 `render` 完全离线；`draft push --dry-run` 不执行任何远端调用。
- 重复投递时，只更新发发先前记录的草稿。不得在更新失败后静默创建第二份草稿来规避错误。
- 退出码 `2` 表示用法或本地配置错误，`3` 表示校验失败或输入已过期，`4` 表示凭据问题，`5` 表示微信投递失败。根据 JSON 错误码和详细信息执行具体修复。
- 使用 `fafa account add --app-secret-env <name>` 配置账号；AppID 与 AppSecret 写入 FaFa 用户配置文件，绝不能写入内容库或源文稿 front matter，也不得通过 CLI JSON 结果输出。
