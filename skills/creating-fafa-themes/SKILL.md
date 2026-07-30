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
3. 创建隔离的标准验证项目：

   ```sh
   review_root="$(mktemp -d)"
   node <skill-root>/scripts/prepare-validation-project.mjs \
     --out "$review_root" \
     --theme <preset-id-or-css-path>
   ```

4. 运行离线校验和 HTML 渲染：

   ```sh
   fafa --json --project "$review_root" check content/theme-validation.md
   fafa --json --project "$review_root" render content/theme-validation.md \
     --out "$review_root/theme-validation.html"
   ```

5. 导出移动与宽屏长图：

   ```sh
   fafa --json --project "$review_root" export content/theme-validation.md \
     --format png --width 390 --out "$review_root/theme-validation-mobile.png"
   fafa --json --project "$review_root" export content/theme-validation.md \
     --format png --width 760 --out "$review_root/theme-validation-wide.png"
   ```

6. **必须实际查看两张 PNG**，逐项检查：
   - 标题层级、长标题换行和连续小标题是否产生视觉噪音；
   - 正文每行容量、段落间距、首行缩进、孤行和中英文标点；
   - 引用、列表、表格、代码是否缩进叠加或横向溢出；
   - 图片、图注、Mermaid 和 LaTeX 是否清晰且不过宽；
   - 390px 与 760px 下信息密度是否都合理。
7. 修复 CSS 后重新执行第 4–6 步，直至没有阻塞问题。用户提供真实文章时，再对真实文章执行相同双宽度检查；标准样稿不能替代真实内容，但没有真实文章时可单独使用并明确此限制。

## 完成门槛

- `check`、`render`、390px PNG 和 760px PNG 均成功。
- 已实际查看两张最终图片，不只是确认文件存在或尺寸正确。
- 已报告主题 ID/路径、验证文章、两张图片路径、修复的问题、实际命令结果和剩余取舍。
- 内置主题同步完成主题注册、共享测试、中英文文档和 VS Code 资源验证。

若 PNG 导出返回 `BROWSER_NOT_FOUND`，运行 `fafa --json browser status`，报告 HTML 路径与恢复方法，然后把视觉验证标记为**未完成**。不得自动下载 Chromium，也不得声称 CSS 校验、HTML 或单测已经替代视觉检查。

VS Code 夜间模式只用于附加诊断；最终硬门槛仍是日间 390px 与 760px PNG，且不得通过强制反色文章或图片伪造夜间适配。
