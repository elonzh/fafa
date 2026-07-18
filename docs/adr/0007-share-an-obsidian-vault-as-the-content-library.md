---
status: accepted
---

# 内容库可以直接作为 Obsidian vault

FaFa 的内容库直接采用 Obsidian 兼容的普通 Markdown 笔记模型，不创建导入副本，也不保留其它文章结构；在 front matter 声明文章标题的普通笔记才是可投递文章，其它笔记保持不受管理。构建阶段展开 Obsidian 的整篇、标题、块和图片嵌入，并将仅在 vault 内有效的普通链接降级为文字，从而保留 Obsidian 创作体验，同时确保微信产物不依赖本地链接语义。
