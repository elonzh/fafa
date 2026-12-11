import { access, chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProject, upsertAccount } from "@fafa/config";
import type {
  WechatArticleImageUploadResult,
  WechatCapabilityProbe,
  WechatCredential,
  WechatDraftArticle,
  WechatDraftClient,
  WechatPermanentImageUploadResult,
} from "@fafa/wechat-client";
import { FaFaError } from "@fafa/domain";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FaFaService, FaFaStateStore, inspectExportBrowser, installExportBrowser } from "../index.js";

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lPccvwAAAABJRU5ErkJggg==",
  "base64",
);

class FakeWechatClient implements WechatDraftClient {
  readonly uploadArticleImage = vi.fn(
    async (): Promise<WechatArticleImageUploadResult> => ({
      url: `https://mmbiz.qpic.cn/article-${this.uploadArticleImage.mock.calls.length}`,
    }),
  );
  readonly uploadPermanentImage = vi.fn(
    async (): Promise<WechatPermanentImageUploadResult> => ({
      mediaId: `cover-${this.uploadPermanentImage.mock.calls.length}`,
      url: `https://mmbiz.qpic.cn/cover-${this.uploadPermanentImage.mock.calls.length}`,
    }),
  );
  readonly createDraft = vi.fn(
    async (_credential: WechatCredential, _article: WechatDraftArticle): Promise<string> => "draft-1",
  );
  readonly updateDraft = vi.fn(async (): Promise<void> => undefined);
  readonly probeDraftCapability = vi.fn(
    async (): Promise<WechatCapabilityProbe> => ({
      ok: true,
      draftApi: true,
      checkedAt: new Date().toISOString(),
    }),
  );
}

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

async function fixture(): Promise<{ root: string }> {
  const root = await mkdtemp(join(tmpdir(), "fafa-application-"));
  temporaryDirectories.push(root);
  await createProject(root);
  const contentRoot = join(root, "content");
  await mkdir(join(contentRoot, "hello"), { recursive: true });
  await writeFile(join(contentRoot, "hello", "cover.png"), TINY_PNG);
  await writeFile(
    join(contentRoot, "hello.md"),
    "---\nid: hello\ntitle: Hello WeChat\ncomments:\n  open: false\n  fansOnly: false\n---\n# Hello\n\n![cover](./hello/cover.png)\n",
  );
  return { root };
}

describe("FaFaService", () => {
  it("exports the clean shared build as standalone UTF-8 HTML exactly once", async () => {
    const { root } = await fixture();
    const service = await FaFaService.open(root, {
      wechat: new FakeWechatClient(),
      home: join(root, ".home"),
    });
    const build = vi.spyOn(service, "build");

    const exported = await service.exportArticle("content/hello.md", {
      format: "html",
      appearance: "night",
    });
    const html = new TextDecoder().decode(exported.bytes);

    expect(build).toHaveBeenCalledOnce();
    expect(exported).toMatchObject({
      articleId: "hello",
      format: "html",
      mimeType: "text/html; charset=utf-8",
      extension: "html",
      browserSource: "none",
      appearance: "night",
      buildHash: expect.any(String),
    });
    expect(html).toContain('data-fafa-appearance="night"');
    expect(html).toContain("Hello WeChat");
    expect(html).toContain("data:image/png;base64,");
    expect(html).not.toContain("data-fafa-line");
    expect(html).not.toContain("fafa-preview-fab");
    expect(html).not.toContain("<script");
    service.close();
  });

  it("builds, exports, and delivers articles with embedded WeChat Mini Programs", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-application-mp-"));
    temporaryDirectories.push(root);
    const home = join(root, ".home");
    await writeFile(
      join(root, "fafa.config.yaml"),
      [
        "version: 1",
        "miniprograms:",
        "  shop:",
        "    appId: wx1234567890abcdef",
        "    nickname: 发发小店",
        "    path: pages/index/index",
        "    fallbackUrl: https://example.com/shop",
        "",
      ].join("\n"),
    );
    await writeFile(join(root, "cover.png"), TINY_PNG);
    await writeFile(join(root, "banner.png"), TINY_PNG);
    await writeFile(join(root, "card.png"), TINY_PNG);
    await writeFile(
      join(root, "post.md"),
      [
        "---",
        "id: mp-post",
        "title: 小程序推文",
        "cover: ./cover.png",
        "---",
        "",
        "欢迎访问 [发发小店](miniprogram://shop/pages/home)。",
        "",
        "[![海报](./banner.png)](miniprogram://shop/pages/banner)",
        "",
        "```miniprogram",
        "ref: shop",
        "title: 今日推荐好物",
        "path: pages/item/detail?id=9",
        "image: ./card.png",
        "```",
        "",
      ].join("\n"),
    );
    await upsertAccount(
      {
        id: "main",
        platform: "wechat",
        name: "测试号",
        appId: "wx0000000000000001",
        appSecret: "secret",
        test: true,
      },
      home,
    );

    const wechat = new FakeWechatClient();
    const service = await FaFaService.open(root, { wechat, home });
    try {
      const built = await service.build("post.md");
      expect(built.artifact.diagnostics.filter((item) => item.severity === "error")).toEqual([]);
      expect(built.artifact.html).toContain("今日推荐好物");
      expect(built.artifact.html).not.toContain("<mp-common-miniprogram");

      const exported = await service.exportArticle("post.md", { format: "html" });
      const exportedHtml = new TextDecoder().decode(exported.bytes);
      expect(exportedHtml).toContain("今日推荐好物");
      expect(exportedHtml).toContain("发发小店");

      const plan = await service.planDraftPush("post.md", "main");
      const receipt = await service.pushDraft("post.md", "main", {
        confirmed: true,
        expectedBuildHash: plan.buildHash,
        expectedAppId: plan.appId,
        expectedAction: plan.action,
      });
      expect(receipt.action).toBe("created");
      expect(wechat.uploadPermanentImage).toHaveBeenCalledTimes(1);
      expect(wechat.uploadArticleImage).toHaveBeenCalledTimes(1); // identical TINY_PNG hash deduplicated across banner/card!
      const pushed = wechat.createDraft.mock.calls[0]?.[1];
      expect(pushed?.content).toContain("<mp-common-miniprogram");
      expect(pushed?.content).toContain('data-miniprogram-appid="wx1234567890abcdef"');
      expect(pushed?.content).toContain('data-miniprogram-path="pages/item/detail?id=9"');
      expect(pushed?.content).toContain('data-miniprogram-title="今日推荐好物"');
      expect(pushed?.content).toContain('data-miniprogram-imageurl="https://mmbiz.qpic.cn/article-1"');
      expect(pushed?.content).toContain('data-miniprogram-type="text"');
      expect(pushed?.content).toContain('data-miniprogram-type="image"');
      expect(pushed?.content).not.toContain("data:image/");
    } finally {
      service.close();
    }
  });

  it("rejects export diagnostics with the shared validation error before resolving a browser", async () => {
    const { root } = await fixture();
    const sourcePath = join(root, "content", "hello.md");
    const source = await readFile(sourcePath, "utf8");
    await writeFile(sourcePath, `${source}\n<div>raw HTML</div>\n`);
    const inspectRuntime = vi.fn(async () => {
      throw new Error("browser resolution must not run for an invalid article");
    });
    const service = await FaFaService.open(root, {
      wechat: new FakeWechatClient(),
      home: join(root, ".home"),
      exporter: { inspectRuntime },
    });

    await expect(service.exportArticle("content/hello.md", { format: "pdf" })).rejects.toMatchObject({
      code: "CHECK_FAILED",
      details: {
        diagnostics: expect.arrayContaining([
          expect.objectContaining({ code: "RAW_HTML_NOT_ALLOWED", severity: "error" }),
        ]),
      },
    });
    expect(inspectRuntime).not.toHaveBeenCalled();
    service.close();
  });

  it("allows export when the shared build contains only warning diagnostics", async () => {
    const { root } = await fixture();
    const sourcePath = join(root, "content", "hello.md");
    const source = await readFile(sourcePath, "utf8");
    await writeFile(sourcePath, `${source}\n\`\`\`not-a-shiki-language\nwarning only\n\`\`\`\n`);
    const service = await FaFaService.open(root, {
      wechat: new FakeWechatClient(),
      home: join(root, ".home"),
    });

    const build = await service.build("content/hello.md");
    expect(build.artifact.diagnostics).toContainEqual(
      expect.objectContaining({ code: "CODE_LANGUAGE_UNSUPPORTED", severity: "warning" }),
    );
    await expect(service.exportArticle("content/hello.md", { format: "html" })).resolves.toMatchObject({
      articleId: "hello",
      format: "html",
    });
    service.close();
  });

  it("inspects and installs browser runtimes from user home without loading a project", async () => {
    const home = await mkdtemp(join(tmpdir(), "fafa-browser-home-"));
    temporaryDirectories.push(home);
    const browserPath = join(home, "chrome");
    const installedPath = join(home, "managed-chrome");
    await writeFile(browserPath, "#!/bin/sh\n");
    await writeFile(installedPath, "#!/bin/sh\n");
    if (process.platform !== "win32") {
      await chmod(browserPath, 0o755);
      await chmod(installedPath, 0o755);
    }

    await expect(inspectExportBrowser(home, { browserPath })).resolves.toEqual({
      status: "ready",
      source: "explicit",
      executablePath: browserPath,
    });
    await expect(
      installExportBrowser(home, {
        runInstaller: async ({ browserDirectory }) => {
          expect(browserDirectory).toBe(join(home, "browsers"));
          return installedPath;
        },
      }),
    ).resolves.toEqual({
      status: "ready",
      source: "managed",
      executablePath: installedPath,
    });
    await expect(access(join(home, "fafa.config.yaml"))).rejects.toThrow();
    await expect(access(join(home, ".fafa"))).rejects.toThrow();
  });

  it("exposes browser inspection and maps installation failures to a stable error", async () => {
    const { root } = await fixture();
    const home = join(root, ".home");
    const browserPath = join(root, "chrome");
    await writeFile(browserPath, "#!/bin/sh\n");
    if (process.platform !== "win32") await chmod(browserPath, 0o755);
    const service = await FaFaService.open(root, {
      wechat: new FakeWechatClient(),
      home,
    });

    await expect(service.inspectExportBrowser({ browserPath })).resolves.toEqual({
      status: "ready",
      source: "explicit",
      executablePath: browserPath,
    });
    await expect(
      service.installExportBrowser({
        runInstaller: async () => {
          throw new Error("download failed");
        },
      }),
    ).rejects.toMatchObject({
      code: "BROWSER_INSTALL_FAILED",
      details: { cause: "download failed" },
    });
    service.close();
  });

  it("builds a self-contained preview and plans an initial draft", async () => {
    const { root } = await fixture();
    const home = join(root, ".home");
    await upsertAccount(
      {
        id: "main",
        platform: "wechat",
        name: "Main",
        appId: "wx-test",
        appSecret: "secret",
        test: true,
      },
      home,
    );
    const wechat = new FakeWechatClient();
    const service = await FaFaService.open(root, { wechat, home });

    const build = await service.build("content/hello.md");
    const plan = await service.planDraftPush("content/hello.md", "main");

    expect(service.state.path).toBe(join(root, ".fafa", "state.json"));
    expect(build.metadata.title).toBe("Hello WeChat");
    expect(build.metadata.imageCaption).toBe("none");
    expect(build.previewHtml).toContain("data:image/png;base64,");
    expect(build.previewHtml).toContain('data-fafa-line="8"');
    expect(build.artifact.html).not.toContain("data-fafa-line");
    expect(plan).toMatchObject({
      articleId: "hello",
      accountId: "main",
      appId: "wx-test",
      action: "create",
      uploads: 2,
    });
    service.close();
  });

  it("applies an article image caption override to preview and delivery HTML", async () => {
    const { root } = await fixture();
    const sourcePath = join(root, "content", "hello.md");
    const source = await readFile(sourcePath, "utf8");
    await writeFile(sourcePath, source.replace("comments:", "imageCaption: alt-only\ncomments:"));
    const service = await FaFaService.open(root, {
      wechat: new FakeWechatClient(),
      home: join(root, ".home"),
    });

    const build = await service.build("content/hello.md");

    expect(build.metadata.imageCaption).toBe("alt-only");
    expect(build.previewHtml).toContain('<span leaf="">cover</span></p>');
    expect(build.artifact.html).toContain('<span leaf="">cover</span></p>');
    service.close();
  });

  it("builds a publishable note directly from an Obsidian vault", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-obsidian-service-"));
    temporaryDirectories.push(root);
    await mkdir(join(root, ".obsidian"));
    await createProject(root);
    await writeFile(join(root, "cover.png"), TINY_PNG);
    await writeFile(join(root, "关注.md"), "欢迎关注 FaFa。 ^follow\n");
    await writeFile(
      join(root, "公众号文章.md"),
      "---\nid: obsidian-post\ntitle: Obsidian 文章\ncomments:\n  open: false\n  fansOnly: false\n---\n# 正文\n\n![[关注#^follow]]\n\n![[cover.png]]\n",
    );
    const service = await FaFaService.open(root, {
      wechat: new FakeWechatClient(),
      home: join(root, ".home"),
    });

    const [articles, build] = await Promise.all([service.listArticles(), service.build("公众号文章.md")]);

    expect(articles).toMatchObject([{ id: "obsidian-post", path: "公众号文章.md" }]);
    expect(build.previewHtml).toContain("欢迎关注 FaFa");
    expect(build.previewHtml).toContain("data:image/png;base64,");
    service.close();
  });

  it("uses generated Mermaid and LaTeX images in previews, covers, and draft uploads", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-mermaid-service-"));
    temporaryDirectories.push(root);
    await createProject(root);
    await mkdir(join(root, "content"), { recursive: true });
    await writeFile(
      join(root, "content", "diagram.md"),
      [
        "---",
        "id: diagram",
        "title: Diagram",
        "codeTheme: github-dark",
        "---",
        "# Architecture",
        "",
        "```mermaid FaFa architecture",
        "flowchart LR",
        "  A[Markdown] --> B[FaFa] --> C[Draft]",
        "```",
        "",
        "Inline $E = mc^2$ formula.",
        "",
        "$$",
        "\\frac{1}{2} + \\frac{1}{3} = \\frac{5}{6}",
        "$$",
        "",
        "```typescript",
        "const ready: boolean = true",
        "```",
        "",
      ].join("\n"),
    );
    const home = join(root, ".home");
    await upsertAccount(
      {
        id: "main",
        platform: "wechat",
        name: "Main",
        appId: "wx-test",
        appSecret: "secret",
        test: true,
      },
      home,
    );
    const wechat = new FakeWechatClient();
    const service = await FaFaService.open(root, { wechat, home });

    const build = await service.build("content/diagram.md");
    expect(build.codeTheme.id).toBe("github-dark");
    expect(build.assets).toHaveLength(4);
    expect(build.cover.id).toContain("cover-fallback-diagram-");
    expect(build.previewHtml).toContain("data:image/png;base64,");
    expect(build.previewHtml).toContain("LaTeX: E = mc^2");
    expect(build.previewHtml).toContain("background-color: #24292e");

    const exported = await service.exportArticle("content/diagram.md", { format: "html" });
    const exportedHtml = new TextDecoder().decode(exported.bytes);
    expect(exportedHtml).toContain("data:image/png;base64,");
    expect(exportedHtml).toContain("LaTeX: E = mc^2");
    expect(exportedHtml).not.toContain("data-fafa-line");
    expect(exportedHtml).not.toContain("fafa-preview-fab");
    expect(exportedHtml).not.toContain("<script");

    const diagramPlan = await service.planDraftPush("content/diagram.md", "main");
    const receipt = await service.pushDraft("content/diagram.md", "main", {
      confirmed: true,
      expectedBuildHash: diagramPlan.buildHash,
      expectedAppId: diagramPlan.appId,
      expectedAction: diagramPlan.action,
    });
    expect(receipt.action).toBe("created");
    expect(wechat.uploadArticleImage).toHaveBeenCalledTimes(3);
    expect(wechat.uploadPermanentImage).toHaveBeenCalledTimes(1);
    expect(wechat.createDraft).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        content: expect.stringContaining("https://mmbiz.qpic.cn/article-"),
      }),
    );
    service.close();
  });

  it("reuses account-independent metadata while tracking deliveries per account", async () => {
    const { root } = await fixture();
    const wechat = new FakeWechatClient();
    const home = join(root, ".home");
    await upsertAccount(
      {
        id: "main",
        platform: "wechat",
        name: "Main",
        appId: "wx-test",
        appSecret: "secret",
        test: true,
      },
      home,
    );
    await upsertAccount(
      {
        id: "second",
        platform: "wechat",
        name: "Second",
        appId: "wx-second",
        appSecret: "secret-2",
        test: true,
      },
      home,
    );
    const service = await FaFaService.open(root, {
      wechat,
      home,
    });

    const firstPlan = await service.planDraftPush("content/hello.md", "main");
    const first = await service.pushDraft("content/hello.md", "main", {
      confirmed: true,
      expectedBuildHash: firstPlan.buildHash,
      expectedAppId: firstPlan.appId,
      expectedAction: firstPlan.action,
    });
    const secondPlan = await service.planDraftPush("content/hello.md", "main");
    const second = await service.pushDraft("content/hello.md", "main", {
      confirmed: true,
      expectedBuildHash: secondPlan.buildHash,
      expectedAppId: secondPlan.appId,
      expectedAction: secondPlan.action,
    });
    const otherPlan = await service.planDraftPush("content/hello.md", "second");
    const otherAccount = await service.pushDraft("content/hello.md", "second", {
      confirmed: true,
      expectedBuildHash: otherPlan.buildHash,
      expectedAppId: otherPlan.appId,
      expectedAction: otherPlan.action,
    });

    expect(first.action).toBe("created");
    expect(second.action).toBe("updated");
    expect(otherAccount).toMatchObject({ accountId: "second", action: "created" });
    expect(wechat.uploadArticleImage).toHaveBeenCalledTimes(2);
    expect(wechat.uploadPermanentImage).toHaveBeenCalledTimes(2);
    expect(wechat.createDraft).toHaveBeenCalledTimes(2);
    expect(wechat.updateDraft).toHaveBeenCalledTimes(1);
    expect(service.state.listOperations()).toHaveLength(3);
    service.close();
  });

  it("enforces preflight confirmation, rejects stale hashes/AppIDs, and makes zero WeChat calls when blocked", async () => {
    const { root } = await fixture();
    const home = join(root, ".home");
    await upsertAccount(
      {
        id: "main",
        platform: "wechat",
        name: "Main",
        appId: "wx-test",
        appSecret: "secret",
        test: true,
      },
      home,
    );
    const wechat = new FakeWechatClient();
    const service = await FaFaService.open(root, { wechat, home });

    await expect(service.pushDraft("content/hello.md", "main")).rejects.toMatchObject({
      code: "CHECK_FAILED",
    });
    await expect(service.planDraftPush("content/hello.md", "missing")).rejects.toMatchObject({
      code: "CREDENTIAL_MISSING",
    });

    const plan = await service.planDraftPush("content/hello.md", "main");
    await writeFile(
      join(root, "content", "hello.md"),
      "---\nid: hello\ntitle: Hello Changed\ncomments:\n  open: false\n  fansOnly: false\n---\n# Changed\n\n![cover](./hello/cover.png)\n",
    );
    await expect(
      service.pushDraft("content/hello.md", "main", {
        confirmed: true,
        expectedBuildHash: plan.buildHash,
        expectedAppId: plan.appId,
        expectedAction: plan.action,
      }),
    ).rejects.toMatchObject({ code: "STALE_BUILD" });

    const freshPlan = await service.planDraftPush("content/hello.md", "main");
    await expect(
      service.pushDraft("content/hello.md", "main", {
        confirmed: true,
        expectedBuildHash: freshPlan.buildHash,
        expectedAppId: "wx-other",
        expectedAction: freshPlan.action,
      }),
    ).rejects.toMatchObject({ code: "STALE_BUILD" });

    expect(wechat.uploadArticleImage).not.toHaveBeenCalled();
    expect(wechat.uploadPermanentImage).not.toHaveBeenCalled();
    expect(wechat.createDraft).not.toHaveBeenCalled();
    expect(wechat.updateDraft).not.toHaveBeenCalled();
    service.close();
  });

  it("serializes concurrent first pushes so duplicate drafts are never created", async () => {
    const { root } = await fixture();
    const home = join(root, ".home");
    await upsertAccount(
      {
        id: "main",
        platform: "wechat",
        name: "Main",
        appId: "wx-test",
        appSecret: "secret",
        test: true,
      },
      home,
    );
    const wechat = new FakeWechatClient();
    wechat.createDraft.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40));
      return "draft-single";
    });
    const service = await FaFaService.open(root, { wechat, home });
    const plan = await service.planDraftPush("content/hello.md", "main");

    const results = await Promise.allSettled([
      service.pushDraft("content/hello.md", "main", {
        confirmed: true,
        expectedBuildHash: plan.buildHash,
        expectedAppId: plan.appId,
        expectedAction: "create",
      }),
      service.pushDraft("content/hello.md", "main", {
        confirmed: true,
        expectedBuildHash: plan.buildHash,
        expectedAppId: plan.appId,
        expectedAction: "create",
      }),
    ]);

    expect(wechat.createDraft).toHaveBeenCalledTimes(1);
    const fulfilled = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ code: "STALE_BUILD" });
    service.close();
  });

  it("blocks duplicate explicit article IDs and isolates receipts by real AppID when an alias is rebound", async () => {
    const { root } = await fixture();
    const home = join(root, ".home");
    await upsertAccount(
      {
        id: "main",
        platform: "wechat",
        name: "Main",
        appId: "wx-first",
        appSecret: "secret-1",
        test: true,
      },
      home,
    );
    const wechat = new FakeWechatClient();
    const service = await FaFaService.open(root, { wechat, home });

    const plan1 = await service.planDraftPush("content/hello.md", "main");
    await service.pushDraft("content/hello.md", "main", {
      confirmed: true,
      expectedBuildHash: plan1.buildHash,
      expectedAppId: plan1.appId,
      expectedAction: plan1.action,
    });

    // Rebind the same local alias "main" to a different real AppID
    await upsertAccount(
      {
        id: "main",
        platform: "wechat",
        name: "Main New",
        appId: "wx-second",
        appSecret: "secret-2",
        test: true,
      },
      home,
    );
    const plan2 = await service.planDraftPush("content/hello.md", "main");
    expect(plan2.appId).toBe("wx-second");
    expect(plan2.action).toBe("create");
    expect(plan2.uploads).toBe(2);

    // Add a second file sharing the same explicit article id "hello"
    await writeFile(
      join(root, "content", "copy.md"),
      "---\nid: hello\ntitle: Copy\n---\n# Copy\n\n![cover](./hello/cover.png)\n",
    );
    const duplicatePlan = await service.planDraftPush("content/hello.md", "main");
    expect(duplicatePlan.diagnostics).toContainEqual(
      expect.objectContaining({ code: "DUPLICATE_ARTICLE_ID", severity: "error" }),
    );
    service.close();
  });

  it("records uncertain draft creates and blocks blind duplicate retries", async () => {
    const { root } = await fixture();
    const home = join(root, ".home");
    await upsertAccount(
      {
        id: "main",
        platform: "wechat",
        name: "Main",
        appId: "wx-uncertain",
        appSecret: "secret",
        test: true,
      },
      home,
    );
    const wechat = new FakeWechatClient();
    wechat.createDraft.mockRejectedValueOnce(
      new FaFaError("WECHAT_API_ERROR", "WeChat draft create timed out", {
        action: "draft create",
        uncertain: true,
      }),
    );
    const service = await FaFaService.open(root, { wechat, home });
    const plan = await service.planDraftPush("content/hello.md", "main");

    await expect(
      service.pushDraft("content/hello.md", "main", {
        confirmed: true,
        expectedBuildHash: plan.buildHash,
        expectedAppId: plan.appId,
        expectedAction: plan.action,
      }),
    ).rejects.toMatchObject({ code: "WECHAT_API_ERROR" });

    await expect(
      service.pushDraft("content/hello.md", "main", {
        confirmed: true,
        expectedBuildHash: plan.buildHash,
        expectedAppId: plan.appId,
        expectedAction: plan.action,
      }),
    ).rejects.toMatchObject({ code: "DELIVERY_FAILED" });
    expect(wechat.createDraft).toHaveBeenCalledTimes(1);
    service.close();
  });
});

describe("FaFaStateStore", () => {
  it("records operations in readable JSON", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-state-"));
    temporaryDirectories.push(root);
    const path = join(root, "state.json");
    const state = new FaFaStateStore(path);
    try {
      state.startOperation({ id: "op-1", type: "render", articleId: "article" });
      state.finishOperation("op-1");
      expect(state.listOperations()).toMatchObject([{ id: "op-1", status: "succeeded" }]);
      expect(JSON.parse(await readFile(path, "utf8"))).toMatchObject({
        version: 1,
        operations: [{ id: "op-1", status: "succeeded" }],
      });
    } finally {
      state.close();
    }
  });

  it("upserts draft and asset mappings", () => {
    const state = new FaFaStateStore(":memory:");
    try {
      state.saveDraftDelivery({
        operationId: "op-1",
        articleId: "article",
        platform: "wechat",
        accountId: "main",
        mediaId: "media-1",
        buildHash: "hash-1",
        action: "created",
        deliveredAt: "2026-07-15T00:00:00.000Z",
      });
      expect(state.getDraftDelivery("article", "wechat", "main")?.mediaId).toBe("media-1");

      state.saveAssetUpload({
        accountId: "main",
        hash: "asset-hash",
        purpose: "inline",
        transformKey: "original",
        url: "https://mmbiz.qpic.cn/image",
        createdAt: "2026-07-15T00:00:00.000Z",
      });
      expect(state.getAssetUpload("main", "asset-hash", "inline", "original")?.url).toContain("qpic");
    } finally {
      state.close();
    }
  });

  it("reloads article image URL mappings without permanent media IDs", async () => {
    const root = await mkdtemp(join(tmpdir(), "fafa-state-"));
    temporaryDirectories.push(root);
    const path = join(root, "state.json");
    const first = new FaFaStateStore(path);
    first.saveAssetUpload({
      accountId: "main",
      hash: "article-image-hash",
      purpose: "inline",
      transformKey: "original",
      url: "https://mmbiz.qpic.cn/article-image",
      createdAt: "2026-07-15T00:00:00.000Z",
    });
    first.close();

    const reloaded = new FaFaStateStore(path);
    try {
      expect(reloaded.getAssetUpload("main", "article-image-hash", "inline", "original")).toMatchObject({
        url: "https://mmbiz.qpic.cn/article-image",
      });
    } finally {
      reloaded.close();
    }
  });
});
