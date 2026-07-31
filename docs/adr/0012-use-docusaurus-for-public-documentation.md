---
status: accepted
---

# 公开文档站统一使用 Docusaurus

`apps/docs` 完整使用 Docusaurus 提供双语内容、导航、本地搜索、主题和静态站点构建，不再保留 VitePress 运行时、配置或依赖。统一站点引擎避免两套目录、国际化与部署契约并存；文档 workspace 保持 CommonJS 包边界以兼容 Docusaurus 生成的服务端 registry，历史 VitePress 设计文档只记录当时背景，不再代表当前实现。代码托管与流水线平台由 ADR 0014 约束。
