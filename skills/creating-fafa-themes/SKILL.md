---
name: creating-fafa-themes
description: Use when designing, creating, revising, or reviewing FaFa WeChat CSS themes, especially when visual hierarchy, mobile reading rhythm, CSS compatibility, or rendered output quality is in question.
---

# 创建 FaFa 主题

把主题当作需要真实排版验收的产品，不把“CSS 合法”或“成功生成 HTML”当作视觉质量证明。

**REQUIRED SUB-SKILL:** 使用 `fafa` 执行 CLI 工作流并遵守内容、浏览器与微信安全边界。

## 工作流

1. 确认目标：
   - 内置主题：编辑 `packages/renderer-wechat/themes/<id>.css`。
   - 项目主题：编辑项目目录内的 CSS 文件。
2. 阅读 [主题契约](references/theme-contract.md)，先检查现有 CSS、目标文章和参考截图。不得修改 Markdown 内容来掩盖排版缺陷。
3. 内置主题先构建开发版 CLI，再创建隔离的批量审阅目录：

   ```sh
   task cli:build
   review_root="$(mktemp -d)"
   node <skill-root>/scripts/render-theme-matrix.mjs --out "$review_root"
   ```

   脚本通过 `fafa --json options` 发现全部内置主题，不维护第二份主题列表；它对每个主题执行标准样稿 `check`、`render`，并输出日间/夜间、390px/760px 四张 PNG 和 `theme-review-report.json`。修改 `base.css` 时必须审阅全部内置主题；只修改一个主题时也必须实际查看该主题的四张最终 PNG。

4. 项目主题使用单主题流程创建隔离项目，并完成日间/夜间、390px/760px 四象限 PNG 导出：

   ```sh
   review_root="$(mktemp -d)"
   node <skill-root>/scripts/prepare-validation-project.mjs \
     --out "$review_root" \
     --theme <preset-id-or-css-path>
   fafa --json --project "$review_root" check content/theme-validation.md
   fafa --json --project "$review_root" render content/theme-validation.md \
     --out "$review_root/theme-validation.html"
   fafa --json --project "$review_root" export content/theme-validation.md \
     --format png --appearance day --width 390 --out "$review_root/theme-validation-day-390.png"
   fafa --json --project "$review_root" export content/theme-validation.md \
     --format png --appearance day --width 760 --out "$review_root/theme-validation-day-760.png"
   fafa --json --project "$review_root" export content/theme-validation.md \
     --format png --appearance night --width 390 --out "$review_root/theme-validation-night-390.png"
   fafa --json --project "$review_root" export content/theme-validation.md \
     --format png --appearance night --width 760 --out "$review_root/theme-validation-night-760.png"
   ```

5. **必须实际查看最终 PNG**，逐项检查：
   - 标题层级、长标题换行和连续小标题是否产生视觉噪音；
   - 正文每行容量、段落间距、首行缩进、孤行和中英文标点；
   - 引用、列表、表格、代码是否缩进叠加或横向溢出；
   - 图片、图注、Mermaid 和 LaTeX 是否清晰且不过宽；
   - 日间/夜间与 390px/760px 下信息密度、对比度是否都合理；
   - 夜间截图是否使用深色外层画布和带内边距的浅色内容面，没有强制改色或反色文章与静态图片。
6. 修复 CSS 后重新执行对应流程，直至没有阻塞问题。用户提供真实文章时，再对真实文章执行相同日间/夜间、390px/760px 四象限检查；标准样稿不能替代真实内容，但没有真实文章时可单独使用并明确此限制。

## 完成门槛

- `check`、`render` 和要求的 PNG 均成功；内置主题、项目主题与可用真实文章均须完成日间/夜间、390px/760px 四象限。
- 已实际查看全部要求的最终图片，不只是确认文件存在或尺寸正确。
- 已报告主题 ID/路径、验证文章、图片路径、修复的问题、实际命令结果和剩余取舍。
- 内置主题同步完成主题注册、共享测试、中英文文档和 `task cli:verify` 打包资源验证。

若矩阵脚本或 PNG 导出返回 `BROWSER_NOT_FOUND`，运行 `fafa --json browser status`，报告 HTML 路径与恢复方法，然后把视觉验证标记为**未完成**。不得自动下载 Chromium，也不得声称 CSS 校验、HTML 或单测已经替代视觉检查。

本地 Web 工作台夜间模式和一次性夜间导出只切换外层阅读环境；不得把显示模式写入内容、项目配置或最终微信公众号 HTML，也不得通过强制反色文章或图片伪造夜间适配。
