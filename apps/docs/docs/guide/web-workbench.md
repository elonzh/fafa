# 本地常驻 Web 工作台

`@elonzh/fafa` 内置了本机常驻 Web 工作台，默认监听 `http://127.0.0.1:47890`（支持 `--port` 覆盖）。你可以在系统浏览器、PWA 独立窗口或 Orca 主区内嵌浏览器标签页中管理多个内容库、实时校样微信公众号排版、导出文档并推送草稿。

## 开机自启常驻服务（推荐）

只需安装一次用户级后台服务，之后无需每次打开终端手动启动：

```sh
fafa service install
fafa ui
```

- **macOS**：安装用户级 LaunchAgent（`~/Library/LaunchAgents/io.elonzh.fafa.plist`），开机自动运行。
- **Linux**：安装 `systemd --user` 服务（`~/.config/systemd/user/fafa.service`）。
- **Windows**：注册当前用户登录触发的计划任务（`FaFaWorkbench`）。

常用运维命令：

```sh
fafa service status
fafa service restart
fafa service logs
fafa service stop
fafa service uninstall
```

如果只需要临时前台启动，也可以直接运行：

```sh
fafa ui --foreground
```

## 多内容库管理与严格隔离

- 在左侧栏顶部点击「内容库」打开本地目录浏览器，添加已有 `fafa.config.yaml` 的项目，或直接在选定目录初始化新内容库。左侧文章目录树支持搜索过滤，并可左右拖动边线调整宽度（双击恢复默认）。
- 也可以在任意项目目录执行 `fafa ui .`（未初始化时可加 `--init`），自动复用已运行的常驻服务并直达对应内容库；传入 `--article <path>`（以及可选 `--tab deliver`）可直接定位到具体文章或投递页签，传入 `--print-url` 可非阻塞地仅输出直达 URL，便于脚本或 AI Agent 接管打开。
- 多内容库登记表保存在用户目录（`<FAFA_HOME>/libraries.json`），不会写入任何项目 Git 仓库；每个内容库拥有独立的运行时、缓存、文件监听器与路由（`/libraries/<id>`），绝不跨项目串库。移出内容库仅解除登记，不会删除磁盘文件。

## 外部编辑监听与实时预览同步

工作台专注排版校样、样式配置、离线校验、导出与草稿投递，不重造 Markdown 正文编辑器。你可以在 Orca 编辑器、VS Code、Obsidian、Cursor 或 AI Agent 中继续写作：

- 工作台基于 `fs.watch` 与项目根目录 `.gitignore` 监听当前活跃内容库中的 `.md`、素材与 `fafa.config.yaml` 变化；
- 外部保存后通过 SSE 自动热刷新微信排版预览，并**保持当前阅读滚动位置**；
- 顶栏支持 `桌面 760px` / `手机 390px` 宽度切换、`日间` / `夜间` 外层阅读环境切换，以及一键「复制正文」直接粘贴到微信公众号后台；
- 右侧检查器「排版」页签集中管理「单篇样式」（写入文章 front matter，支持一键「恢复默认」）、「内容库默认配置」（读写 `fafa.config.yaml`）与「离线校验」诊断列表。

> 夜间诊断模式只切换外层阅读环境与界面控件，文章正文容器保持浅色且不反色图片、Mermaid 与 LaTeX 静态图片。

## 导出 HTML / PDF / PNG

右侧检查器「投递」页签中的「导出文档」复用共享应用层构建结果，默认沿用**当前预览显示模式**（日间或夜间，夜间默认文件名带 `-night` 后缀），且不会调用微信公众号接口：

- **HTML**：无需浏览器，直接下载离线独立网页；
- **PDF / PNG（默认 390 CSS px）**：使用显式浏览器路径、`<FAFA_HOME>/browsers/` 受管理 Chromium 运行时或本机 Chrome / Edge，从不自动下载；若缺失浏览器，点击面板中的安装按钮即可下载受控运行时并直接重新导出；
- 勾选「同步保存到文章同目录」可将导出产物一并写入磁盘。

## 微信公众号草稿箱与安全边界

- 左侧栏底部「账号」管理 `<FAFA_HOME>/config.json` 中的公众号凭据（所有读取接口均不回传 `appSecret` 明文），「记录」展示当前内容库的本地操作历史。
- 右侧检查器「投递」页签中的「公众号草稿箱」严格分两步：**预检草稿**（无副作用，返回新建/更新动作、素材上传与复用数量、构建哈希）→ **确认写入**草稿箱。FaFa 绝不执行正式发布。
- Web 服务严格仅绑定 `127.0.0.1`，不输出跨站 CORS 头，并对 API 强制校验 `Host`、`Origin`/`Sec-Fetch-Site` 及写请求自定义防 CSRF 头；本机任意浏览器或 PWA 书签均可直接访问 `http://127.0.0.1:47890`，无需额外解锁授权。

## 安装为独立窗口（PWA）与 Orca 协作

- **独立窗口（PWA）**：在 Chrome / Edge 地址栏点击「安装应用」，或在 Safari 选择「添加到程序坞」，即可像原生软件一样从程序坞一键打开。
- **配合 Orca 写作**：在 Orca 中间区域用文件编辑器或 AI Agent 写文章，运行 `fafa ui . --article <文章路径> --print-url` 获取文章直达链接，再通过 `orca tab create --url "<url>" --focus`（或手动访问 `http://127.0.0.1:47890`）在 Orca 主区内嵌浏览器标签页中打开，即可获得宽屏左编右看、保存自动刷新的完整体验。
