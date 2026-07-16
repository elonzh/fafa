---
status: accepted
---

# 微信公众号请求客户端独立于 FaFa 适配层

微信公众号 OpenAPI 请求、Access Token 生命周期、接口 DTO 和平台错误属于项目无关能力，统一放入不依赖任何其它 FaFa 包的 `wechat-client`。客户端通过 `TokenStore` 接口接收缓存策略，并使用明确区分永久素材的接口名称，避免与正文图片上传接口混淆。

`wechat-adapter` 只负责 FaFa 内部目录中的文件 Token 缓存、将 `WechatApiError` 转换为稳定的 `FaFaError`，以及装配默认客户端。Markdown、HTML、账号选择、素材复用、草稿幂等、构建哈希和内部状态继续属于应用层。客户端和适配层都不提供正式发布接口。
