# Obsidian 工作流

Obsidian vault 可以直接作为 FaFa 项目，不需要把笔记复制到单独内容库。把 `fafa.config.yaml` 放在 vault 根目录，省略 `contentDirs` 即可递归发现文章。

## 嵌入内容

FaFa 支持 Obsidian 整篇、标题、块和图片嵌入：

```md
![[共享/项目说明]]
![[共享/项目说明#背景]]
![[共享/项目说明#^important]]
![[assets/diagram.png|流程图]]
```

共享笔记和图片会参与最终构建哈希；任一依赖变化后，旧预检不能继续投递。普通内部链接会安全降级为可读文字，避免生成公众号无法解析的 `obsidian://` 或 vault 相对链接。

## 建议

- 文章必须有 `title` front matter；普通笔记可保持无标题元数据，不会被当作文章发现。
- 用 `.gitignore` 隐藏模板、私密目录或临时草稿；需要时仍可显式指定项目内文件。
- 图片与嵌入路径不能越过项目目录。

仓库中的 `examples/obsidian-vault` 覆盖普通笔记、共享块和图片嵌入，可用于离线试验。
