import { describe, expect, it } from "vitest";
import { validateCommitMessage } from "../scripts/check-commit-message.mjs";

describe("commit message convention", () => {
  it("accepts a Conventional Commits header with a complete Chinese body", () => {
    expect(
      validateCommitMessage(
        "feat(vscode): 优化预览交互\n\n变更：\n- 将固定工具栏改为悬浮菜单。\n\n验证：\n- pnpm check 通过。\n",
      ),
    ).toEqual([]);
  });

  it("rejects a non-conventional or non-Chinese header", () => {
    expect(validateCommitMessage("update preview\n\n变更：优化预览。\n验证：pnpm check。")).toContain(
      "标题必须遵循 <type>(<scope>): <中文说明>，例如 feat(vscode): 优化预览交互",
    );
  });

  it("requires both change and verification sections", () => {
    expect(validateCommitMessage("fix: 修复主题切换\n\n修复了文章主题写回时的异常。")).toEqual(
      expect.arrayContaining(["提交正文必须包含“变更：”章节", "提交正文必须包含“验证：”章节"]),
    );
  });
});
