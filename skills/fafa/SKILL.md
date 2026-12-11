---
name: fafa
description: 使用 FaFa CLI 管理预置或项目 CSS 主题、Shiki 代码主题与图片图注，发现、校验、渲染和预览包含 Markdown、LaTeX 公式、Obsidian 嵌入或 Mermaid 图表的本地文章，并将文章与图片安全投递到已配置的微信公众号草稿。适用于 FaFa 项目、fafa.config.yaml、文章 front matter、主题 CSS、代码高亮、图片图注、LaTeX、Mermaid、Obsidian 笔记与块嵌入、微信公众号草稿自动化，以及把 Markdown 转换成微信兼容 HTML 的任务。本技能绝不正式发布，也不重复实现 CSS 内联或渲染规则。
---

# 发发

只把 `fafa` CLI 作为执行层。始终以 Markdown 和本地素材为权威来源；不得通过直接编辑平台 HTML 或远端草稿来代替修改源文件。所有包含空格或中文的路径都必须加双引号。

## 决策与执行流程

### 1. 环境定位与文章发现

1. 查找 `fafa.config.yaml` 以定位项目根目录，并运行 `fafa --version`；如果命令不可用，停止操作并说明安装方式（`npm install -g @elonzh/fafa`，需 Node.js 22.12+）。
2. 如需固定 CLI 人类可读输出语言，使用全局选项 `--language en` 或 `--language zh-CN`；不要据此修改文章语言或 front matter。自动化调用统一加 `--json`（stdout 为稳定协议，stderr 为面向人的诊断）。
3. 当文章路径不明确时，运行：

   ```sh
   fafa --json --project "<root>" articles
   ```

### 2. 调整主题、代码高亮与图片图注

先查询当前可用值（7 套内置主题、8 套支持的 Shiki 代码主题、6 种图注模式与配置项）：

```sh
fafa --json options
```

然后直接编辑源文件：

- 项目默认值写入 `fafa.config.yaml` 的 `defaults.theme`、`defaults.codeTheme`、`defaults.imageCaption`；
- 单篇覆盖写入目标文章 front matter 的 `theme`、`codeTheme`、`imageCaption`；
- 自定义 CSS 主题填写项目内相对路径（如 `themes/brand.css`），不要在 Markdown 正文中手写 `<style>`、临时 class、高亮 HTML 或模拟图注 HTML。

### 3. 校验源文稿（必须先通过）

创建或修改 front matter、正文、图片、共享片段或主题 CSS 后，运行：

```sh
fafa --json --project "<root>" check "<article>"
```

修复源文件诊断并重复运行 `check`，直至退出码为 `0`。从 stdin 校验、渲染或导出时，把文章参数设为 `-` 并通过 `--source-path "<article>"` 指定已有源文稿身份（stdin 必须包含完整 front matter）。

### 4. 本地预览与工作台直达

校验通过后，生成离线 HTML 预览或打开本地 Web 工作台（支持保存后自动热刷新）：

```sh
# 生成本地预览 HTML（默认写入 .fafa/previews/）
fafa --json --project "<root>" render "<article>"

# 裸 URL 输出：--print-url 自动确保后台工作台就绪并仅打印单个直达 URL（不可与 --foreground 同用）
fafa ui "<root>" --print-url
fafa ui "<root>" --article "<article>" --print-url

# 结构化输出：读取返回的 data.launchUrl
fafa --json ui "<root>" --article <article> --tab deliver --print-url
```

示例（含空格与中文路径务必加引号）：

```sh
fafa ui "examples/obsidian-vault" --article "文章/Obsidian 示例.md" --print-url
```

在 Orca 等具备内嵌浏览器的宿主环境中，一行命令直接在新标签页打开（此处用不带 `--json` 的 `--print-url` 获取裸 URL）：

```sh
orca tab create --url "$(fafa ui "<root>" --article "<article>" --print-url)" --focus
```

若无宿主内嵌浏览器，直接将 `fafa ui ... --print-url` 输出的 URL 提供给用户。

### 5. 导出 HTML / PDF / PNG

确认 `check` 已通过后，使用共享构建结果导出：

```sh
fafa --json --project "<root>" export "<article>" --format html
fafa --json --project "<root>" export "<article>" --format pdf --out "<output.pdf>"
fafa --json --project "<root>" export "<article>" --format png --width 390 --out "<output.png>"
fafa --json --project "<root>" export "<article>" --format png --appearance night
```

- `--appearance day|night` 是一次性导出选项（默认 `day`）。夜间导出只切换外层画布为深色，保持浅色内容面与文章/图片原色；不得写回 front matter、项目配置或微信草稿。默认夜间文件名附加 `-night` 后缀。
- HTML 不需要浏览器。PDF（A4）或 PNG 返回 `BROWSER_NOT_FOUND` 时，先运行 `fafa --json browser status`；仅当用户明确要求下载受管理运行时，才运行 `fafa --json browser install`（或用 `--browser-path "<path>"` 指定本机 Chrome/Edge）。

### 6. 微信公众号草稿箱预检与确认投递

1. **先执行无微信写入副作用的预检**：

   ```sh
   fafa --json --project "<root>" draft push "<article>" --account "<account-id>" --dry-run
   ```

2. **向用户展示预检计划并等待明确确认**：必须向用户清楚列出目标文章、账号、动作（新建或原位更新）、素材上传/复用数量以及返回的 `buildHash`。未获得用户针对该计划的明确确认前，停止在本地并不得执行真实投递。
3. **凭已确认的 `buildHash` 执行真实投递**：

   ```sh
   fafa --json --project "<root>" draft push "<article>" --account "<account-id>" --confirm-hash "<buildHash>"
   ```

   若源文稿或任一依赖在确认后发生变化，共享应用层会因 `buildHash` 不一致拒绝写入（退出码 `3`）；必须重新预检并再次向用户确认。

4. **汇报结果**：报告操作 ID、动作、账号、草稿 `media_id` 和构建哈希。不得声称文章已发布；最终发布必须由用户在微信公众号后台人工完成。

## 源文件与声明式富内容规则

- `contentDirs` 缺失时默认使用 `fafa.config.yaml` 所在目录；根 `.gitignore` 只过滤自动发现与工作台监听。显式文章必须在 `contentDirs` 内且为 Markdown 文件；项目内共享素材和 Obsidian 嵌入片段可位于内容目录外，但绝不能越出项目根。
- 每篇源文稿都是普通 Markdown 文件，在 front matter 声明非空 `title` 后成为可发现文章；不得把 `account`、`accountId` 或 `accounts` 写入 front matter。
- **Mermaid**：使用 ` ```mermaid ` 围栏，构建期离线转静态 PNG；不要写入脚本或内嵌 SVG。
- **LaTeX**：行内用 `$...$`、块级用独占段落 `$$...$$`，构建期由受限 MathJax 转静态 PNG；不要使用 `\require`、外部链接或手写公式 SVG。
- **微信小程序**：文字/图片跳转用 `[文本](miniprogram://<alias-or-appId>/<path>)` 或 `[![alt](img)](miniprogram://<alias-or-appId>/<path>)`，卡片用 ` ```miniprogram ` YAML 围栏（可配合 `fafa.config.yaml` 的 `miniprograms` 别名，封面推荐 5:4 并走正文图片上传）；不得手写原始 `<mp-common-miniprogram>` 或 `<a>` HTML。
- **Obsidian**：使用 `![[note]]`、`![[note#heading]]`、`![[note#^block-id]]`、`![[img|alt]]`；不要预先复制片段内容，普通内部链接会安全降级为可读文字。
- **图片来源**：支持项目内相对路径与 HTTPS 远程图。不要把 Markdown 中的图片替换成微信临时 URL；正文图片由 FaFa 通过 `/cgi-bin/media/uploadimg` 上传，仅封面写入永久素材库。

## 安全、离线边界与故障恢复

- **无正式发布能力**：不存在 `publish` 命令或隐藏发布参数，绝不调用微信正式发布接口。
- **离线边界**：使用本地素材时，`articles`、`options`、`check`、`render`、`export` 与 `draft push --dry-run` 全程离线；若文章引用 HTTPS 远程图片，构建阶段会下载该图片；以上命令均不调用微信公众号接口。
- **账号安全**：使用 `fafa account add --app-secret-env <ENV_NAME>` 配置账号，凭据以 `0600` 权限存入用户目录 `<FAFA_HOME>/config.json`，绝不写入内容库、front matter 或 CLI JSON 输出。
- **幂等更新**：重复投递严格原位更新 `.fafa/state.json` 记录的同一草稿，绝不在更新失败后静默新建第二份草稿。
- **退出码**：`0` 成功，`2` 用法/配置/缺少浏览器（`BROWSER_NOT_FOUND`），`3` 校验失败或构建哈希过期，`4` 凭据缺失，`5` 微信投递失败，`1` 内部错误或导出/安装失败。
