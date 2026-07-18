---
status: accepted
---

# 微信凭据保存在用户配置文件

FaFa 将 AppID 与 AppSecret 一起保存在用户配置目录的 `config.json`，不再依赖 macOS Keychain、独立凭据文件或运行时环境变量覆盖。配置文件使用受限权限并在所有 CLI 与桌面返回值中移除 AppSecret，以明文文件的安全取舍换取跨平台、可理解和易自动化的单一配置模型；该文件不得进入内容库或版本控制。
