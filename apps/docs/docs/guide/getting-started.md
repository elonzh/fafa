# 快速开始

FaFa 把 Markdown、front matter 和本地图片作为权威来源，生成微信公众号兼容 HTML，并只向微信公众号草稿箱写入内容。正式发布仍须在公众号后台人工完成。

## 准备一个项目

安装 **Node.js 22.12 或更高版本**后，全局安装 `@elonzh/fafa` 并初始化项目：

```sh
npm install -g @elonzh/fafa
fafa init ./my-content
cd my-content
mkdir -p content/hello
```

`fafa init` 只创建 `fafa.config.yaml`。接着准备一张封面图 `content/hello/cover.png` 与一篇源文稿 `content/hello.md`（文章必须包含非空 `title` front matter，且具备封面或至少一张正文/生成图片）：

```markdown
---
title: 你好，发发
author: 作者名
cover: ./hello/cover.png
---

# 你好，发发

这是我的第一篇微信公众号草稿。
```

> 如果已克隆源码仓库，想直接体验带配图、公式与图表的完整示例，先构建内部包再运行：
>
> ```sh
> pnpm install
> task cli:build
> pnpm fafa --project examples/getting-started articles
> pnpm fafa --project examples/getting-started check content/hello-fafa.md
> ```

项目由 `fafa.config.yaml` 定义。省略 `contentDirs` 时，配置文件所在目录就是内容目录；FaFa 会递归发现具有非空 `title` front matter 的 Markdown。

## 校验、预览与导出

```sh
fafa --project . articles
fafa --project . check content/hello.md
fafa --project . render content/hello.md
fafa --project . export content/hello.md --format html
```

- 使用本地素材时，`articles`、`check`、`render` 与 `export` 可全程离线；若文章引用 HTTPS 远程图片，构建阶段会下载该图片。以上命令均不调用微信公众号接口。
- `render` 默认把包含内联图片的独立预览 HTML 写到 `.fafa/previews/`。
- 你也可以在内容库根目录运行 `fafa ui . --article content/hello.md` 打开本地 Web 工作台实时预览，并在外部编辑器保存后自动热刷新。Shiki、Mermaid、LaTeX、图片图注和主题都在共享构建层处理，CLI 与本地 Web 工作台输出完全一致。
- 如需导出 PDF（A4）或 PNG 长图，先执行 `fafa browser status` 检查浏览器运行时；需要时再显式运行 `fafa browser install`。

## 投递草稿

先通过环境变量导入 `AppSecret` 配置账号（不会进入项目 Git），再探测接口权限并执行无微信写入副作用的预检：

```sh
export WECHAT_APP_SECRET='replace-me'
fafa account add --id main --name 主账号 --app-id wx123 --app-secret-env WECHAT_APP_SECRET
unset WECHAT_APP_SECRET

fafa account probe main
fafa --project . draft push content/hello.md --account main --dry-run
```

核对预检返回的文章、账号、动作（新建或原位更新）、上传数量和 `buildHash` 后，再执行真实投递：

```sh
# 在交互终端中确认后写入草稿箱
fafa --project . draft push content/hello.md --account main

# 或在非交互终端 / 脚本中显式传入预检返回的 buildHash
fafa --project . draft push content/hello.md --account main --confirm-hash <buildHash>
```

真实 `draft push` 必须在共享层校验明确确认且 `buildHash`、目标账号和动作均未变化后才上传素材并写入草稿箱；FaFa 只创建或原位更新草稿，不提供公众号正式发布命令。

下一步可阅读[本地常驻 Web 工作台](./web-workbench)、[内容目录](./content-library)、[Markdown 能力](./markdown)或[项目配置](../reference/configuration)。
