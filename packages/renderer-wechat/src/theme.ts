import { readFile, realpath, stat } from "node:fs/promises";
import { basename, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { FaFaError } from "@fafa/domain";
import { type SupportedLocale, createTranslator } from "@fafa/i18n";
import juice from "juice";

export interface WechatTheme {
  id: string;
  name: string;
  description: string;
  source: "preset" | "file";
  reference: string;
  css: string;
}

export interface WechatThemePresetSummary {
  id: string;
  name: string;
  description: string;
}

const MAX_THEME_CSS_BYTES = 256 * 1024;
const presetIds = ["default", "minimal", "warm", "tech", "elegant", "green", "official"] as const;
const themeMessages = {
  en: {
    "default.name": "Classic Blue",
    "default.description": "Clear and composed, suited to general articles and long-form reading.",
    "minimal.name": "Minimal Monochrome",
    "minimal.description": "Restrained decoration for essays, opinions, and analytical writing.",
    "warm.name": "Warm Orange",
    "warm.description": "Warm and approachable for life, growth, and people stories.",
    "tech.name": "Tech Cyan",
    "tech.description": "High-contrast cyan and blue for technology and product analysis.",
    "elegant.name": "Elegant Gold",
    "elegant.description": "Refined and restrained for culture, books, and brand content.",
    "green.name": "Natural Green",
    "green.description": "Fresh and calm for health, nature, and sustainability.",
    "official.name": "Official Document",
    "official.description":
      "Formal and restrained for notices, reports, policies, and institutional writing.",
    "custom.description": "Project theme file {path}",
  },
  "zh-CN": {
    "default.name": "经典蓝",
    "default.description": "清晰稳重，适合通用文章和长文阅读。",
    "minimal.name": "极简黑白",
    "minimal.description": "弱化装饰，适合观点、随笔和诊断排版。",
    "warm.name": "暖橙人文",
    "warm.description": "温暖亲和，适合生活、成长和人物故事。",
    "tech.name": "科技青",
    "tech.description": "高对比的青蓝色调，适合技术文章和产品解析。",
    "elegant.name": "雅致金棕",
    "elegant.description": "克制典雅，适合文化、读书和品牌内容。",
    "green.name": "自然绿",
    "green.description": "清爽平和，适合健康、自然和可持续主题。",
    "official.name": "公文红",
    "official.description": "庄重克制，适合通知、报告、政策解读和机构文章。",
    "custom.description": "项目主题文件 {path}",
  },
} as const;

const presetIdSet = new Set<string>(presetIds);
const inlineOptions: juice.Options = {
  applyAttributesTableElements: false,
  applyHeightAttributes: false,
  applyStyleTags: false,
  applyWidthAttributes: false,
  preserveFontFaces: false,
  preserveImportant: false,
  preserveKeyFrames: false,
  preserveMediaQueries: false,
  preservePseudos: false,
  removeStyleTags: true,
  resolveCSSVariables: true,
  xmlMode: false,
};

function themeError(message: string, details?: Record<string, unknown>): FaFaError {
  return new FaFaError("CONFIG_INVALID", message, details);
}

function themeAssetPath(filename: string): string {
  const packagedThemesDirectory = process.env.FAFA_INTERNAL_THEMES_DIR;
  if (packagedThemesDirectory) {
    if (!isAbsolute(packagedThemesDirectory)) {
      throw themeError("FAFA_INTERNAL_THEMES_DIR must be an absolute path");
    }
    return resolve(packagedThemesDirectory, filename);
  }
  return fileURLToPath(new URL(`../themes/${filename}`, import.meta.url));
}

async function readCss(path: string, reference: string): Promise<string> {
  let css: string;
  try {
    if (!(await stat(path)).isFile()) throw themeError(`Theme path is not a file: ${reference}`);
    css = await readFile(path, "utf8");
  } catch (error) {
    if (error instanceof FaFaError) throw error;
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw themeError(`Theme file does not exist: ${reference}`);
    }
    throw error;
  }
  if (Buffer.byteLength(css, "utf8") > MAX_THEME_CSS_BYTES) {
    throw themeError(`Theme file exceeds ${MAX_THEME_CSS_BYTES} bytes: ${reference}`);
  }
  return css;
}

function validateThemeCss(css: string, reference: string): void {
  const forbidden: Array<[RegExp, string]> = [
    [/@import\b/i, "@import is not allowed"],
    [/@(?:font-face|keyframes|media|supports|container|layer)\b/i, "CSS at-rules cannot be inlined"],
    [/url\s*\(/i, "url() is not allowed"],
    [/expression\s*\(/i, "CSS expressions are not allowed"],
    [/(?:javascript|data)\s*:/i, "executable or embedded URLs are not allowed"],
    [/(?:behavior|-moz-binding)\s*:/i, "browser behavior bindings are not allowed"],
    [/position\s*:\s*(?:fixed|absolute|sticky)/i, "unsupported positioning is not allowed"],
    [/display\s*:\s*grid/i, "CSS grid is not supported by the WeChat target"],
  ];
  for (const [pattern, message] of forbidden) {
    if (pattern.test(css)) throw themeError(`Invalid theme CSS ${reference}: ${message}`);
  }
  try {
    juice.inlineContent(
      '<section class="fafa-article"><p class="fafa-paragraph"><span leaf="">test</span></p></section>',
      css,
      inlineOptions,
    );
  } catch (error) {
    throw themeError(`Unable to parse theme CSS: ${reference}`, {
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

async function baseCss(): Promise<string> {
  return readCss(themeAssetPath("base.css"), "base.css");
}

export function listWechatThemePresets(locale: SupportedLocale = "zh-CN"): WechatThemePresetSummary[] {
  const t = createTranslator(locale, themeMessages);
  return presetIds.map((id) => ({
    id,
    name: t(`${id}.name`),
    description: t(`${id}.description`),
  }));
}

export async function resolveWechatTheme(
  projectRoot: string,
  reference: string,
  locale: SupportedLocale = "zh-CN",
): Promise<WechatTheme> {
  const base = await baseCss();
  if (presetIdSet.has(reference)) {
    const metadata = listWechatThemePresets(locale).find(({ id }) => id === reference);
    if (!metadata) throw themeError(`Unknown built-in WeChat theme: ${reference}`);
    const preset = await readCss(themeAssetPath(`${reference}.css`), reference);
    const css = `${base}\n${preset}`;
    validateThemeCss(css, reference);
    return { ...metadata, source: "preset", reference, css };
  }

  const root = resolve(projectRoot);
  const path = isAbsolute(reference) ? resolve(reference) : resolve(root, reference);
  const lexicalRel = relative(root, path);
  if (
    lexicalRel !== "" &&
    (isAbsolute(lexicalRel) || lexicalRel === ".." || lexicalRel.startsWith(`..${sep}`))
  ) {
    throw themeError(`Theme file escapes project root: ${reference}`);
  }
  if (extname(path).toLowerCase() !== ".css") {
    throw themeError(`Theme file must use .css: ${reference}`);
  }
  const custom = await readCss(path, reference);
  const [canonicalRoot, canonicalTheme] = await Promise.all([realpath(root), realpath(path)]);
  const canonicalRel = relative(canonicalRoot, canonicalTheme);
  if (
    canonicalRel !== "" &&
    (isAbsolute(canonicalRel) || canonicalRel === ".." || canonicalRel.startsWith(`..${sep}`))
  ) {
    throw themeError(`Theme file escapes project root via symlink: ${reference}`);
  }
  validateThemeCss(custom, reference);
  const relativePath = canonicalRel.split(sep).join("/");
  const t = createTranslator(locale, themeMessages);
  return {
    id: `file:${relativePath}`,
    name: basename(relativePath, extname(relativePath)),
    description: t("custom.description", { path: relativePath }),
    source: "file",
    reference: relativePath,
    css: `${base}\n${custom}`,
  };
}

export function inlineWechatTheme(html: string, theme: WechatTheme): string {
  let inlined: string;
  try {
    inlined = juice.inlineContent(html, theme.css, inlineOptions);
  } catch (error) {
    throw themeError(`Unable to inline theme CSS: ${theme.reference}`, {
      message: error instanceof Error ? error.message : String(error),
    });
  }
  return inlined
    .replaceAll(/\sclass=(?:"[^"]*"|'[^']*')/g, "")
    .replaceAll(/<span\s+leaf(?=[\s>])/g, '<span leaf=""');
}
