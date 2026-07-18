import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { FaFaService } from "@fafa/application";
import { afterEach, describe, expect, it } from "vitest";
import { resolveDesktopThemeDirectory } from "./theme-directory.js";

const temporaryDirectories: string[] = [];
const repositoryRoot = resolve(import.meta.dirname, "../../../..");

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

describe("resolveDesktopThemeDirectory", () => {
  it("uses Electron resources in a packaged application", () => {
    expect(
      resolveDesktopThemeDirectory({
        appPath: "/Applications/FaFa.app/Contents/Resources/app.asar",
        isPackaged: true,
        resourcesPath: "/Applications/FaFa.app/Contents/Resources",
      }),
    ).toBe("/Applications/FaFa.app/Contents/Resources/themes");
  });

  it("builds an article with preset themes in desktop development mode", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "fafa-desktop-theme-"));
    temporaryDirectories.push(projectRoot);
    await cp(resolve(repositoryRoot, "examples/getting-started"), projectRoot, { recursive: true });

    const previousDirectory = process.env.FAFA_INTERNAL_THEMES_DIR;
    process.env.FAFA_INTERNAL_THEMES_DIR = resolveDesktopThemeDirectory({
      appPath: resolve(repositoryRoot, "apps/desktop"),
      isPackaged: false,
      resourcesPath: "/unused",
    });

    let service: FaFaService | undefined;
    try {
      service = await FaFaService.open(projectRoot);
      const build = await service.build("content/hello-fafa.md", "demo");

      expect(build.theme.id).toBe("default");
      expect(build.previewHtml).toContain("从 Markdown 到公众号草稿");
      expect(build.previewHtml).toContain("data:image/png;base64,");
    } finally {
      service?.close();
      if (previousDirectory === undefined) delete process.env.FAFA_INTERNAL_THEMES_DIR;
      else process.env.FAFA_INTERNAL_THEMES_DIR = previousDirectory;
    }
  });
});
