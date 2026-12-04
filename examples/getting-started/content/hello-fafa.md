---
id: hello-fafa
title: 从 Markdown 到公众号草稿：认识发发
author: 发发示例
cover: ./hello-fafa/cover.svg
summary: 一个完全离线可构建的发发示例，演示 Markdown、图片、文章元信息和微信 HTML。
comments:
  open: false
  fansOnly: false
theme: default
codeTheme: github-light
imageCaption: title-first
---

# 从 Markdown 到公众号草稿

发发把本地 Markdown、平台元信息和图片组合成可复现的微信公众号草稿。

![发发的本地优先流程](./hello-fafa/cover.svg "Markdown 到公众号草稿的本地优先流程")

## 为什么从本地开始

- Markdown 和图片可以一起进入版本控制。
- 同一份文章元信息可以投递到不同公众号账号。
- 本地预览能快速反馈，公众号草稿仍是最终验收位置。

> 正式发布始终由人在公众号后台完成。

## 确定性的流水线

| 阶段   | 结果                         |
| ------ | ---------------------------- |
| Check  | Markdown、元信息和素材诊断   |
| Render | 全内联微信 HTML 与本地预览   |
| Draft  | 素材上传和草稿新增或原位更新 |

```text
source markdown -> asset pipeline -> wechat renderer -> platform draft
```

更多说明见 [项目 README](https://github.com/elonzh/fafa)。
