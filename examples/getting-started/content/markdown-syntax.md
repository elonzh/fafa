---
id: markdown-syntax
title: FaFa 支持的 Markdown 语法总览
author: 发发示例
cover: ./hello-fafa/cover.svg
summary: 一篇离线可构建的语法示例，展示 Markdown、GFM、Shiki 代码高亮、LaTeX 公式和 Mermaid 图表。
comments:
  open: true
  fansOnly: false
theme: "tech"
codeTheme: "light-plus"
imageCaption: "none"
---

# Markdown 语法总览

这篇文章集中展示 FaFa 当前可以稳定转换为微信公众号 HTML 的 Markdown 语法。正文可以包含普通段落、**粗体**、_斜体_、~~删除线~~和 `行内代码`。

同一个段落也可以使用[安全的 HTTPS 链接](https://github.com/elonzh/fafa)，或者通过行尾反斜杠创建硬换行。\
这一行会紧跟在上一行之后，但在预览中保留换行。

![发发的本地优先流程](./hello-fafa/cover.svg)

## 标题层级

### 三级标题

#### 四级标题

##### 五级标题

###### 六级标题

标题从一级到六级都可以参与主题排版。文章通常只使用一个一级标题，再用二级和三级标题组织主要结构。

## 引用

> 本地 Markdown 和素材始终是内容权威来源。
>
> 微信公众号草稿用于最终验收，正式发布仍由人在平台后台完成。

## 无序列表

- 源文稿进入离线校验。
- 素材经过路径与格式检查。
  - 项目内图片可以直接引用。
  - HTTPS 图片会经过安全下载流程。
- 主题 CSS 在构建时转换为内联样式。

## 有序列表

1. 运行 `check` 修复阻塞诊断。
2. 运行 `render` 检查离线预览。
3. 运行草稿投递预检确认影响范围。
4. 用户明确确认后才创建或更新草稿。

## 表格

| 能力     | 输入                         | 输出                 |
| -------- | ---------------------------- | -------------------- |
| 校验     | Markdown、front matter、素材 | 结构化诊断           |
| 渲染     | Markdown AST 与主题 CSS      | 全内联微信 HTML      |
| 草稿预检 | 构建结果与账号               | 新建或更新计划       |
| 草稿同步 | 未变化的构建哈希             | 微信公众号草稿箱回执 |

## 代码

行内命令适合写成 `pnpm fafa check`。多行代码使用带语言标识的围栏代码块，FaFa 会使用文章 `codeTheme` 指定的 Shiki 主题完成语法高亮：

```ts
const workflow = ["check", "render", "draft push --dry-run"];

for (const step of workflow) {
  console.log(`执行：${step}`);
}
```

原始 HTML 不允许直接写入正文；需要讲解 HTML 时，把它放进代码块：

```html
<section>这段内容只作为代码展示，不会被当作原始 HTML 执行。</section>
```

## LaTeX 公式

使用单个美元符号书写行内公式，例如质能方程 $E = mc^2$ 会和正文保持在同一行。独占一段的双美元符号用于展示公式：

$$
x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}
$$

AMS 对齐环境也可以在离线构建阶段交给 MathJax 处理：

$$
\begin{aligned}
f(x) &= x^2 + 2x + 1 \\
     &= (x + 1)^2
\end{aligned}
$$

## Mermaid 图表

语言标识为 `mermaid` 的围栏代码块会在离线构建阶段转换为静态图片，并和普通图片一起进入预览、素材哈希与草稿上传流程：

```mermaid FaFa 离线构建流程
flowchart LR
  SOURCE[Markdown] --> CHECK[离线校验]
  CHECK --> RENDER[Shiki、MathJax 与 Mermaid 渲染]
  RENDER --> DRAFT[公众号草稿]
```

---

## 组合使用

一篇实际文章通常会组合标题、段落、列表、引用、表格、代码、公式和图片。主题只决定表现形式，不改变 Markdown 中表达的内容结构。
