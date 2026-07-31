# Changelog

## [0.2.0](https://github.com/elonzh/fafa/compare/v0.1.0...v0.2.0) (2026-07-31)


### ⚠ BREAKING CHANGES

* **desktop:** 不再提供 Electron 桌面应用、FaFa.app、DMG/ZIP 发行物以及随应用捆绑的 CLI。
* **config:** 项目配置不再接受 contentDir；需要删除该字段或改为 contentDirs 数组。

### Features

* **apps:** 接入多语言图注与公式发行能力 ([020dedc](https://github.com/elonzh/fafa/commit/020dedcb17aa163fc76f90fdcdbea00782a65cbc))
* **cli:** 支持导出 HTML PDF 和 PNG ([6bf3c75](https://github.com/elonzh/fafa/commit/6bf3c75c0b464967237dbb55a71531e3e4b376b9))
* **config:** 支持多内容目录与 Git 忽略规则 ([027e754](https://github.com/elonzh/fafa/commit/027e75434b78eaad3bb24ee1b1f576523408ed5f))
* **core:** 统一国际化、图注与公式渲染能力 ([7c1b92e](https://github.com/elonzh/fafa/commit/7c1b92ed91fd3a9cc609f0efe9442ff430903c6b))
* **docs:** 建立中英文文档站点基础 ([59d1feb](https://github.com/elonzh/fafa/commit/59d1febae8e30d525123260eb8242f40ee261023))
* **docs:** 添加文档站容器镜像构建 ([2279e62](https://github.com/elonzh/fafa/commit/2279e62406a3da6631e3fa2f6e7f8fc4e4da26fd))
* **docs:** 迁移站点至 Docusaurus ([8396b79](https://github.com/elonzh/fafa/commit/8396b79a086c0ab6855e1ab803651b7154b5fc21))
* **export:** 增加共享 PDF 与图片导出能力 ([52f2f05](https://github.com/elonzh/fafa/commit/52f2f05c616397810f9f67958bd86997bc486214))
* **export:** 支持日间与夜间模式导出 ([3c73261](https://github.com/elonzh/fafa/commit/3c73261df35081545df0f6ff5486a5ac3ba10b33))
* **renderer:** 添加代码高亮与 Mermaid 图表支持 ([b43b9e5](https://github.com/elonzh/fafa/commit/b43b9e5d8753457ba3176248550c97ddbf461268))
* **skill:** 添加 FaFa 主题创建与渲染验证技能 ([ecb274a](https://github.com/elonzh/fafa/commit/ecb274aee4ff6a97e9f995896c105ce88d25fe4a))
* **skill:** 添加内置主题双模式批量审阅 ([da49c21](https://github.com/elonzh/fafa/commit/da49c21ec51a9c72db2a3e11e5df5106c9e01b78))
* **theme:** 添加公文红内置主题 ([82dfb3e](https://github.com/elonzh/fafa/commit/82dfb3e3be1f66a074bbefa7d10c81c1c813d537))
* **vscode:** add FaFa workspace extension ([8ca73b4](https://github.com/elonzh/fafa/commit/8ca73b498672e6ccab39b1dd629cdcc849a9a509))
* **vscode:** 支持切换电脑与手机预览 ([332bccb](https://github.com/elonzh/fafa/commit/332bccbc2a2c4dffc4f7b604af611a92503461a3))
* **vscode:** 支持夜间预览诊断模式 ([a99c502](https://github.com/elonzh/fafa/commit/a99c502ed102844b4ee565de568ed8312f888cf9))
* **vscode:** 支持导出 PDF 与 PNG 长图 ([17a846d](https://github.com/elonzh/fafa/commit/17a846d746ea4beafb47ea7f85248f3363c99300))
* 完善 VS Code 预览与仓库开发流程 ([d39634d](https://github.com/elonzh/fafa/commit/d39634d6bdcf4b2b03f7856216a823c16800f653))


### Bug Fixes

* **ci:** 修复冷启动构建顺序 ([4884de3](https://github.com/elonzh/fafa/commit/4884de3c8f83a8ca8a216b367368ece70182148d))
* **cli:** 修复浏览器命令与导出文件名 ([b4d82c9](https://github.com/elonzh/fafa/commit/b4d82c90bb3a16e493cf9fc194acc688c9107ae6))
* **export:** 修复导出校验与跨入口一致性 ([8f4f081](https://github.com/elonzh/fafa/commit/8f4f0811989aa60de36c7cd523df251abbf31ca1))
* **export:** 修复浏览器运行时安全与安装 ([2ad82df](https://github.com/elonzh/fafa/commit/2ad82df45e13ca61516e5865febbf8ef41f98391))
* **release:** 保持开发版版本线 ([9af095a](https://github.com/elonzh/fafa/commit/9af095ad62b79ba0b3ede2aa17756a99f785ec0e))
* **release:** 排除生成变更日志重排 ([c7b2ff0](https://github.com/elonzh/fafa/commit/c7b2ff0dc4c1a353ace120139180ade7e575aaba))
* **test:** 将 __tests__ 移入源码目录 ([dfeaad9](https://github.com/elonzh/fafa/commit/dfeaad97748bc9feb01906d4078c117c8b86607c))
* **test:** 遵循 Vitest 的 __tests__ 目录约定 ([a28fd0a](https://github.com/elonzh/fafa/commit/a28fd0a8fde75ea1abbfc4e655d852ead602c8b1))
* **theme:** 修正内置主题排版与双模式可读性 ([0cff58d](https://github.com/elonzh/fafa/commit/0cff58dceccbd8a0893f37e948125e677f2ab476))
* **vscode:** 兼容 Windows 公式包验证 ([cd3a15d](https://github.com/elonzh/fafa/commit/cd3a15d2444afc2860ff12a9db9cd6013804ec86))
* **vscode:** 区分导出取消与失败状态 ([7a9fd7f](https://github.com/elonzh/fafa/commit/7a9fd7f7abb366cbb2a5c649f1b95b2ad2923984))
* **vscode:** 提升夜间预览键盘焦点对比度 ([ea06c3e](https://github.com/elonzh/fafa/commit/ea06c3e2eb20d7496f973d1bcd81267f816b2c2b))
* **wechat:** 正文图片改用图文上传接口 ([e3a7775](https://github.com/elonzh/fafa/commit/e3a7775492fa63a331967a5fc1fbc716e652b57b))


### Code Refactoring

* **desktop:** 移除 Electron 桌面端实现 ([b38a398](https://github.com/elonzh/fafa/commit/b38a398f2d5d568114af8c91d45d45e63f3b7e54))
