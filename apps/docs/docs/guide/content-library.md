# 内容目录

FaFa 不把文章正文存进独立数据库。每个项目的权威边界是 `fafa.config.yaml` 所在目录；本地 Web 工作台仅在用户目录 `<FAFA_HOME>/libraries.json` 登记多个本地内容库路径，并为每个内容库维护独立运行时与监听器。

## 一个或多个目录

```yaml
version: 1
contentDirs:
  - articles
  - notes/public
```

每个目录必须是项目内存在的相对目录，不能重复、互相嵌套或越过项目边界。FaFa 会递归发现 Markdown，因此文章不需要直接放在目录根部。

省略 `contentDirs` 时，默认值是当前配置文件所在目录：

```yaml
version: 1
defaults:
  theme: default
```

## `.gitignore`

如果配置文件所在目录有 `.gitignore`，文章自动发现与本地 Web 工作台的文件变化监听都会遵循其规则。`node_modules`、`dist`、`out`、`release`、`coverage` 与 `.fafa` 也不会被自动扫描。

自动发现会过滤被忽略的 Markdown；通过 CLI 参数或文稿引用显式指定的项目内文件仍允许处理。这让草稿或私有素材可以保持不出现在内容树中，同时在明确指定时继续校验。

## 本地状态

预览、草稿回执、内容哈希和素材缓存只写入 `.fafa/`。该目录不是内容权威来源，必须保持在 Git 忽略范围内；删除后可以由源 Markdown 和远端草稿状态重新建立。
