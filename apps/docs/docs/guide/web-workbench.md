# 本地常驻 Web 工作台

`@elonzh/fafa` 内置了本机常驻 Web 工作台，默认监听 `http://127.0.0.1:47890`（首次启动支持 `--port` 覆盖；若服务已在运行，后续 `fafa ui` 会优先复用当前运行实例的实际端口）。你可以在系统浏览器、PWA 独立窗口或 Orca 主区内嵌浏览器标签页中管理多个内容库、实时校样微信公众号排版、导出文档并推送草稿。

## 用户级后台常驻服务（推荐）

只需安装一次用户级后台服务，登录后自动常驻本机，无需为每个项目单独开终端：

```sh
fafa service install
fafa ui
```

- **macOS**：安装当前用户图形会话的 LaunchAgent（`~/Library/LaunchAgents/io.elonzh.fafa.plist`），用户登录桌面会话后启动。
- **Linux**：安装 `systemd --user` 用户服务（`~/.config/systemd/user/fafa.service`）。
- **Windows**：注册当前用户登录触发的计划任务（`FaFaWorkbench`）。

常用运维命令（安装时会记录当前 Node 与 `fafa` CLI 路径；卸载 `@elonzh/fafa` 前请先运行 `fafa service uninstall`）：

```sh
fafa service status
fafa service restart
fafa service logs
fafa service stop
fafa service uninstall
```

若未安装后台服务，直接运行 `fafa ui` 会以当前终端进程监听并打开浏览器；临时显式前台运行可使用：

```sh
fafa ui --foreground
```

## 多内容库管理与严格隔离

- 在左侧栏顶部点击「内容库」打开本地目录浏览器，添加已有 `fafa.config.yaml` 的项目，或直接在选定目录初始化新内容库。左侧文章目录树支持搜索过滤，并可左右拖动边线调整宽度（双击恢复默认）。
- 也可以在含 `fafa.config.yaml` 的内容库根目录执行 `fafa ui .`（目录未初始化时可加 `--init`），复用已运行服务并直达该内容库；传入 `--article <path>`（以及可选 `--tab deliver`）可直接定位到具体文章或投递页签。传入 `--print-url` 会自动确保后台工作台就绪并仅向 stdout 打印单个可立即打开的 URL（不弹系统浏览器、不阻塞，且不能与 `--foreground` 同用），便于脚本或 AI Agent 一行组合调用。
- 多内容库登记表保存在用户目录（`<FAFA_HOME>/libraries.json`），不会写入任何项目 Git 仓库；每个内容库拥有独立的运行时、内存预览缓存、文件监听器与路由（`/libraries/<id>`），绝不跨项目串库。移出内容库仅解除登记，不会删除磁盘文件。

## 外部编辑监听与实时预览同步

工作台专注排版校样、样式配置、离线校验、导出与草稿投递，不重造 Markdown 正文编辑器。你可以在 Orca 编辑器、VS Code、Obsidian、Cursor 或 AI Agent 中继续写作：

- 工作台基于 `fs.watch` 与项目根目录 `.gitignore` 监听当前活跃内容库中的 `.md`、素材与 `fafa.config.yaml` 变化（被 `.gitignore` 忽略的文件不触发监听，但显式引用时仍可读取）；
- 外部保存后通过 SSE 自动热刷新微信排版预览，并**保持当前阅读滚动位置**；编辑被其他文章嵌入的 Obsidian 共享笔记时，当前打开的宿主文章预览同样自动失效并刷新；
- 顶栏支持 `桌面 760px` / `手机 390px` 宽度切换、`日间` / `夜间` 外层阅读环境切换，以及一键「复制正文」直接粘贴到微信公众号后台；
- 右侧检查器「排版」页签集中管理「单篇样式」（写入文章 front matter，支持一键「恢复默认」）、「内容库默认配置」（读写 `fafa.config.yaml`）与「离线校验」诊断列表。

> 夜间诊断模式只切换外层阅读环境与界面控件，文章正文容器保持浅色且不反色图片、Mermaid 与 LaTeX 静态图片。

## 导出 HTML / PDF / PNG

右侧检查器「投递」页签中的「导出文档」复用共享应用层构建结果，默认沿用**当前预览显示模式**（日间或夜间，夜间默认文件名带 `-night` 后缀），且不会调用微信公众号接口：

- **HTML**：无需额外的 Chromium 导出运行时，直接下载独立网页；
- **PDF（A4）与 PNG（默认 390 CSS px、2 倍像素）**：按顺序使用 `<FAFA_HOME>/browsers/` 受管理 Chromium 运行时或本机 Chrome / Edge，从不自动下载（如需自定义浏览器路径或 PNG 宽度，请使用 `fafa export` CLI；顶栏桌面/手机预览宽度不改变 PNG 导出宽度）；若缺失浏览器，点击面板中的安装按钮下载受控运行时，安装完成后点击「重新导出」即可；
- 勾选「同步保存到文章同目录」可将导出产物一并写入源文稿所在目录（拒绝覆盖符号链接）。

## 微信公众号草稿箱与安全边界

- 左侧栏底部「账号」管理 `<FAFA_HOME>/config.json` 中的公众号凭据（所有读取接口均不回传 `appSecret` 明文），「记录」展示当前内容库的本地操作历史。
- 右侧检查器「投递」页签中的「公众号草稿箱」严格分两步：**预检草稿**（无微信写入副作用，返回新建/更新动作、素材上传与复用数量、构建哈希）→ **确认写入**草稿箱（服务端强制核对 `buildHash`、目标真实 `appId` 与动作一致）。FaFa 绝不执行正式发布。
- **访问与隔离边界**：服务端严格仅绑定 `127.0.0.1` 回环地址，不输出跨站 CORS 头。所有请求强制校验 `Host` 白名单（`/api/health` 仅做 `Host` 校验供健康探测），其余 `/api/*` 请求校验同源 `Origin` / `Sec-Fetch-Site`，写请求额外校验自定义防 CSRF 头；本机任意浏览器或 PWA 书签均可直连 `http://127.0.0.1:47890`。内容库的文章、缓存、配置、导出、草稿和操作记录按 `libraryId` 严格隔离；账号凭据、内容库列表和浏览器运行时由用户目录 `<FAFA_HOME>` 共享。

## 安装为独立窗口（PWA）与 Orca 协作

- **独立窗口（PWA）**：在 Chrome / Edge 地址栏点击「安装应用」，或在 Safari 选择「添加到程序坞」，即可像原生软件一样从程序坞打开（独立窗口仍依赖本机后台服务运行）。
- **配合 Orca 写作**：在 Orca 中间区域用文件编辑器或 AI Agent 写文章，一行命令 `orca tab create --url "$(fafa ui . --article "<文章路径>" --print-url)" --focus` 即可在 Orca 主区内嵌浏览器标签页中直接打开对应文章，获得宽屏左编右看、保存自动刷新的完整体验。
