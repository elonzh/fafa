# FaFa 合并内容库树设计 QA

- Source visual truth: `docs/implementation/codex-flat-project-tree-reference.png`
- Implementation screenshot: `docs/implementation/fafa-flat-content-tree.png`
- Side-by-side comparison: `docs/implementation/fafa-flat-content-tree-comparison.png`
- Viewport: Electron 窗口 1203 × 768；对照区域为左侧栏顶部 284 × 314，归一化至 257 × 284
- State: 两个最近内容库同时展开；当前选中 `getting-started/hello-fafa.md`

**Full-view comparison evidence**

- 参考图采用一个连续的项目树：项目是一级文件夹，内容直接缩进在项目下面。
- 实现已移除原来的“内容库列表 + 分隔线 + 当前文件树”三段结构，改为单一 `@pierre/trees` 树。
- 两个内容库根节点和各自的 Markdown 层级同时可见；切换另一内容库的文章后，全部根节点仍保留在侧栏。

**Focused region comparison evidence**

- 字体与排版：沿用 FaFa 既有系统字体与紧凑树密度；根节点和文档节点的字号、行高层级清楚。
- 间距与布局：内容库根节点连续排列，子节点统一缩进，没有额外分隔线或重复标题区。
- 颜色与视觉变量：继续使用现有 shadcn 中性色和选中态；未引入新的颜色体系。
- 图片与资产：目标只包含标准文件夹图标和文本，使用 `@pierre/trees` 内置图标，不需要新增位图资产。
- 文案与内容：保留 FaFa 的“内容库”术语，文件名来自真实 Markdown；没有把参考图的示例项目或聊天文案写入产品。

**Findings**

- 没有 P0、P1 或 P2 差异。用户要求的核心交互层级已经一致。
- [P3] FaFa 仍保留品牌拖动区，并高亮当前文档而不是只高亮内容库根节点。这是桌面窗口拖动和编辑定位所需的产品约束，不影响平铺交互。

**Open Questions**

- 无阻塞问题。

**Implementation Checklist**

- [x] 内容库和 Markdown 合并到一个树组件。
- [x] 多个最近内容库同时展示文件层级。
- [x] 跨内容库点击文章时切换项目并打开目标 Markdown。
- [x] 保留未保存修改的切换保护。
- [x] 键盘选择、展开/折叠和侧栏滚动继续由树组件提供。

**Comparison history**

- 初次完整重启后，内容库与文件节点已连续显示；未发现需要修复的 P0/P1/P2 差异。

**Follow-up Polish**

- 如后续需要更接近 Codex，可考虑弱化文档图标，并给内容库根节点增加独立的活动态。

final result: passed
