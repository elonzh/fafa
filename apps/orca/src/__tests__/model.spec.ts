import { access, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { FaFaError } from "@fafa/domain";
import { describe, expect, it } from "vitest";
import {
  chunkText,
  deepestProjectRoot,
  isMissingBrowserError,
  isPathInside,
  setFrontmatterCodeTheme,
  setFrontmatterImageCaption,
  setFrontmatterTheme,
  shortHash,
} from "../model.ts";
import { createOrcaTranslator, ORCA_MESSAGES, resolveOrcaLocale } from "../panel-i18n.ts";

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const pluginRoot = join(appRoot, "plugin");
const repoRoot = resolve(appRoot, "../..");

describe("Orca model helpers", () => {
  it("updates and inserts front matter fields without corrupting body", () => {
    const markdown = [
      "---",
      'title: "Hello FaFa"',
      'theme: "default"',
      "---",
      "",
      "# Heading",
      "",
      "Body text.",
    ].join("\n");

    const withTheme = setFrontmatterTheme(markdown, "editorial");
    expect(withTheme).toContain('theme: "editorial"');
    expect(withTheme).toContain("# Heading\n\nBody text.");

    const withCodeTheme = setFrontmatterCodeTheme(withTheme, "github-dark");
    expect(withCodeTheme).toContain('codeTheme: "github-dark"');

    const withCaption = setFrontmatterImageCaption(withCodeTheme, "alt-first");
    expect(withCaption).toContain('imageCaption: "alt-first"');
  });

  it("rejects empty values or missing front matter delimiters", () => {
    expect(() => setFrontmatterTheme("# No frontmatter", "default")).toThrow(FaFaError);
    expect(() => setFrontmatterTheme("---\ntitle: A\n---\nBody", "   ")).toThrow(FaFaError);
  });

  it("resolves nested paths, chunks long text, and detects missing browser errors", () => {
    expect(isPathInside("/tmp/vault", "/tmp/vault/articles/post.md")).toBe(true);
    expect(isPathInside("/tmp/vault", "/tmp/other/post.md")).toBe(false);
    expect(deepestProjectRoot(["/tmp/a", "/tmp/a/b"], "/tmp/a/b/c.md")).toBe("/tmp/a/b");
    expect(shortHash("abcdef1234567890")).toBe("abcdef1234");
    expect(chunkText("abcdefghij", 4)).toEqual(["abcd", "efgh", "ij"]);
    expect(isMissingBrowserError(new FaFaError("BROWSER_NOT_FOUND", "missing"))).toBe(true);
    expect(isMissingBrowserError(new FaFaError("EXPORT_FAILED", "failed"))).toBe(false);
  });
});

describe("Orca bilingual i18n", () => {
  it("keeps zh-CN and en message keys aligned and interpolates values", () => {
    expect(Object.keys(ORCA_MESSAGES.en).sort()).toEqual(Object.keys(ORCA_MESSAGES["zh-CN"]).sort());
    expect(resolveOrcaLocale(undefined)).toBe("zh-CN");
    expect(resolveOrcaLocale("zh_CN")).toBe("zh-CN");
    expect(resolveOrcaLocale("en-US")).toBe("en");
    const zh = createOrcaTranslator("zh-CN");
    const en = createOrcaTranslator("en");
    expect(zh("status.ready", { count: 3 })).toContain("3");
    expect(en("status.ready", { count: 3 })).toContain("3");
  });
});

describe("Orca plugin manifest contract", () => {
  it("stays synchronized with workspace versions and enforces draft-only boundaries", async () => {
    const [rootPkg, orcaPkg, manifest] = await Promise.all([
      readFile(join(repoRoot, "package.json"), "utf8").then((text) => JSON.parse(text)),
      readFile(join(appRoot, "package.json"), "utf8").then((text) => JSON.parse(text)),
      readFile(join(pluginRoot, "orca-plugin.json"), "utf8").then((text) => JSON.parse(text)),
    ]);

    expect(orcaPkg.version).toBe(rootPkg.version);
    expect(manifest.version).toBe(rootPkg.version);
    expect(manifest.manifestVersion).toBe(2);
    expect(manifest.execution).toBe("trusted-worker");
    expect(manifest.contributes.panels.map((panel: { id: string }) => panel.id)).toEqual([
      "workspace",
      "preview",
    ]);
    const commandIds: string[] = manifest.contributes.commands.map((command: { id: string }) => command.id);
    expect(commandIds.some((id) => /publish/i.test(id))).toBe(false);
    await expect(access(join(pluginRoot, manifest.icon))).resolves.toBeUndefined();
    await expect(access(join(pluginRoot, manifest.cover.path))).resolves.toBeUndefined();
    expect(manifest.license).toBe("MIT");
  });
});
