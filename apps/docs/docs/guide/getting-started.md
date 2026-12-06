# 快速开始

FaFa 把 Markdown、front matter 和本地图片作为权威来源，生成微信兼容 HTML，并只向微信公众号草稿箱写入内容。正式发布仍须在公众号后台人工完成。

## 准备一个项目

安装 Node.js 22 或更高版本后，通过 npm 全局安装 CLI 并初始化项目：

```sh
npm install -g @elonzh/fafa
fafa init ./my-content
cd my-content
```

如果已克隆源码仓库，也可以直接运行自带示例：

```sh
pnpm fafa --project examples/getting-started articles
```

项目由 `fafa.config.yaml` 定义。省略 `contentDirs` 时，配置文件所在目录就是内容目录；FaFa 会递归发现具有 `title` front matter 的 Markdown。

## 校验与预览

```sh
fafa --project . check article.md
fafa --project . render article.md
```

`check` 完全离线。`render` 默认把包含内联图片的 HTML 写到 `.fafa/previews/`。你也可以运行 `fafa ui .` 在本地 Web 工作台中实时预览，并在外部编辑器保存后自动热刷新。Shiki、Mermaid、LaTeX、图片图注和主题都在共享构建层处理，因此 CLI 与本地 Web 工作台得到完全相同的结果。

## 投递草稿

先配置账号，再执行无副作用预检：

```sh
fafa account add --id main --name 主账号 --app-id wx123 --app-secret-env WECHAT_APP_SECRET
fafa --project . draft push article.md --account main --dry-run
```

确认预检中的文章、账号、上传数量和动作后，移除 `--dry-run`。真实 `draft push` 仍会要求明确确认；FaFa 只创建或更新草稿，不提供公众号正式发布命令。

下一步可阅读[本地常驻 Web 工作台](./web-workbench)、[内容目录](./content-library)、[Markdown 能力](./markdown)或[项目配置](../reference/configuration)。
