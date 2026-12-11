import { createHash } from "node:crypto";
import { type Diagnostic, FaFaError, type ResolvedAsset } from "@fafa/domain";
import { type SupportedLocale, createTranslator } from "@fafa/i18n";
import type { ParsedArticle } from "@fafa/markdown";
import { type DiagramColors, fromShikiTheme, renderMermaidSVG } from "beautiful-mermaid";
import type { Code, Node } from "mdast";
import type { InlineMath, Math } from "mdast-util-math";
import sharp from "sharp";
import { createBundledHighlighter } from "shiki/core";
import { createOnigurumaEngine } from "shiki/engine/oniguruma";
import { bundledLanguages, bundledLanguagesAlias } from "shiki/langs";
import { bundledThemes } from "shiki/themes";
import { renderLatexPng } from "./latex.js";

export interface CodeHighlightTheme {
  id: string;
  name: string;
  description: string;
}

export interface PreparedCodeToken {
  content: string;
  color?: string;
  backgroundColor?: string;
  fontStyle?: number;
}

export interface PreparedCodeBlock {
  kind: "code";
  language?: string;
  lines: PreparedCodeToken[][];
  foreground: string;
  background: string;
}

export interface PreparedMermaidBlock {
  kind: "mermaid";
  asset: ResolvedAsset;
  alt: string;
}

export interface PreparedLatexFormula {
  kind: "math";
  asset: ResolvedAsset;
  display: boolean;
  width: number;
  verticalAlign: number;
}

export type PreparedRichBlock = PreparedCodeBlock | PreparedMermaidBlock | PreparedLatexFormula;

export interface WechatRenderPreparation {
  codeTheme: CodeHighlightTheme;
  blocks: ReadonlyMap<Node, PreparedRichBlock>;
  assets: ResolvedAsset[];
  diagnostics: Diagnostic[];
}

const MAX_HIGHLIGHTED_CODE_CHARS = 100_000;
const MAX_MERMAID_CHARS = 50_000;
const MAX_MERMAID_BLOCKS = 20;
const MAX_LATEX_CHARS = 10_000;
const MAX_LATEX_FORMULAS = 100;

const codeThemeIds = [
  "github-light",
  "min-light",
  "light-plus",
  "rose-pine-dawn",
  "github-dark",
  "nord",
  "one-dark-pro",
  "dracula",
] as const;
const codeThemeNames: Record<(typeof codeThemeIds)[number], string> = {
  "github-light": "GitHub Light",
  "min-light": "Min Light",
  "light-plus": "Light Plus",
  "rose-pine-dawn": "Rosé Pine Dawn",
  "github-dark": "GitHub Dark",
  nord: "Nord",
  "one-dark-pro": "One Dark Pro",
  dracula: "Dracula",
};
const codeThemeMessages = {
  en: {
    "github-light": "A clear, neutral light code theme.",
    "min-light": "A minimal light theme with low visual noise.",
    "light-plus": "The classic light theme familiar from VS Code.",
    "rose-pine-dawn": "A soft, warm light code theme.",
    "github-dark": "A high-contrast dark code theme.",
    nord: "A calm blue-gray dark theme.",
    "one-dark-pro": "A classic dark theme for technical writing.",
    dracula: "A vivid, colorful dark theme.",
  },
  "zh-CN": {
    "github-light": "清晰中性的浅色代码主题。",
    "min-light": "低干扰的极简浅色代码主题。",
    "light-plus": "接近 VS Code 的经典浅色主题。",
    "rose-pine-dawn": "柔和温暖的浅色代码主题。",
    "github-dark": "高对比度的深色代码主题。",
    nord: "冷静克制的蓝灰深色主题。",
    "one-dark-pro": "适合技术文章的经典深色主题。",
    dracula: "色彩鲜明的深色代码主题。",
  },
} as const;

const codeThemeIdSet = new Set<string>(codeThemeIds);
const createHighlighter = createBundledHighlighter({
  langs: bundledLanguages,
  themes: bundledThemes,
  engine: () => createOnigurumaEngine(import("shiki/wasm")),
});
const highlighterPromise = createHighlighter({
  langs: [],
  themes: [...codeThemeIds],
});

function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function walk(node: Node, visitor: (node: Node) => void): void {
  visitor(node);
  if ("children" in node && Array.isArray(node.children)) {
    for (const child of node.children as Node[]) walk(child, visitor);
  }
}

function diagnosticLocation(article: ParsedArticle, node: Node): NonNullable<Diagnostic["location"]> {
  const start = node.position?.start;
  return start
    ? {
        file: article.manuscript.sourcePath,
        line: start.line + article.sourceLineOffset,
        column: start.column,
      }
    : { file: article.manuscript.sourcePath };
}

function plainCodeBlock(
  value: string,
  colors: { foreground: string; background: string },
  language?: string,
): PreparedCodeBlock {
  return {
    kind: "code",
    ...(language ? { language } : {}),
    lines: value.split("\n").map((line) => [{ content: line || " ", color: colors.foreground }]),
    ...colors,
  };
}

function knownLanguage(language: string): boolean {
  return language in bundledLanguages || language in bundledLanguagesAlias;
}

interface RgbaColor {
  red: number;
  green: number;
  blue: number;
  alpha: number;
}

function matchingParenthesis(value: string, openIndex: number): number {
  let depth = 0;
  for (let index = openIndex; index < value.length; index += 1) {
    if (value[index] === "(") depth += 1;
    if (value[index] === ")") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  throw new Error("Unable to resolve an unterminated CSS function in the Mermaid SVG.");
}

function splitCssArguments(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] === "(") depth += 1;
    else if (value[index] === ")") depth -= 1;
    else if (value[index] === "," && depth === 0) {
      parts.push(value.slice(start, index).trim());
      start = index + 1;
    }
  }
  parts.push(value.slice(start).trim());
  return parts;
}

function replaceCssFunctions(value: string, name: string, resolve: (contents: string) => string): string {
  let output = value;
  const marker = `${name}(`;
  for (let attempt = 0; attempt < 1_000; attempt += 1) {
    const start = output.lastIndexOf(marker);
    if (start < 0) return output;
    const open = start + name.length;
    const close = matchingParenthesis(output, open);
    output = `${output.slice(0, start)}${resolve(output.slice(open + 1, close))}${output.slice(close + 1)}`;
  }
  throw new Error(`Unable to resolve all ${name}() functions in the Mermaid SVG.`);
}

function parseCssColor(value: string): RgbaColor {
  const normalized = value.trim().toLocaleLowerCase();
  if (normalized === "transparent") return { red: 0, green: 0, blue: 0, alpha: 0 };
  const match = /^#([\da-f]{3,8})$/i.exec(normalized);
  if (!match) throw new Error(`Unsupported Mermaid theme color: ${value}`);
  let hex = match[1] ?? "";
  if (hex.length === 3 || hex.length === 4) {
    hex = [...hex].map((character) => character.repeat(2)).join("");
  }
  if (hex.length !== 6 && hex.length !== 8) {
    throw new Error(`Unsupported Mermaid theme color: ${value}`);
  }
  return {
    red: Number.parseInt(hex.slice(0, 2), 16),
    green: Number.parseInt(hex.slice(2, 4), 16),
    blue: Number.parseInt(hex.slice(4, 6), 16),
    alpha: hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1,
  };
}

function colorByte(value: number): number {
  return Math.round(Math.max(0, Math.min(255, value)));
}

function formatCssColor(color: RgbaColor): string {
  const hex = (value: number) => colorByte(value).toString(16).padStart(2, "0");
  const alpha = colorByte(color.alpha * 255);
  return `#${hex(color.red)}${hex(color.green)}${hex(color.blue)}${alpha === 255 ? "" : hex(alpha)}`;
}

function parseWeightedColor(value: string): { color: RgbaColor; weight?: number } {
  const match = /^(.*?)(?:\s+([\d.]+)%)?$/.exec(value.trim());
  if (!match?.[1]) throw new Error(`Invalid color-mix() entry in Mermaid SVG: ${value}`);
  return {
    color: parseCssColor(match[1]),
    ...(match[2] === undefined ? {} : { weight: Number.parseFloat(match[2]) }),
  };
}

function mixCssColors(firstValue: string, secondValue: string): string {
  const first = parseWeightedColor(firstValue);
  const second = parseWeightedColor(secondValue);
  const firstWeight = first.weight ?? (second.weight === undefined ? 50 : 100 - second.weight);
  const secondWeight = second.weight ?? 100 - firstWeight;
  const totalWeight = firstWeight + secondWeight;
  if (!Number.isFinite(totalWeight) || totalWeight <= 0) {
    throw new Error("Invalid color-mix() weights in Mermaid SVG.");
  }
  const firstAlphaWeight = first.color.alpha * firstWeight;
  const secondAlphaWeight = second.color.alpha * secondWeight;
  const alphaWeight = firstAlphaWeight + secondAlphaWeight;
  const channel = (firstChannel: number, secondChannel: number) =>
    alphaWeight === 0
      ? 0
      : (firstChannel * firstAlphaWeight + secondChannel * secondAlphaWeight) / alphaWeight;
  return formatCssColor({
    red: channel(first.color.red, second.color.red),
    green: channel(first.color.green, second.color.green),
    blue: channel(first.color.blue, second.color.blue),
    alpha: alphaWeight / totalWeight,
  });
}

function resolveCssValue(value: string, variables: ReadonlyMap<string, string>): string {
  const withVariables = replaceCssFunctions(value, "var", (contents) => {
    const [name, fallback] = splitCssArguments(contents);
    if (!name?.startsWith("--")) throw new Error(`Invalid CSS variable in Mermaid SVG: ${contents}`);
    const resolved = variables.get(name);
    if (resolved !== undefined) return resolved;
    if (fallback !== undefined) return fallback;
    throw new Error(`Unresolved CSS variable in Mermaid SVG: ${name}`);
  });
  return replaceCssFunctions(withVariables, "color-mix", (contents) => {
    const [space, first, second] = splitCssArguments(contents);
    if (space?.toLocaleLowerCase() !== "in srgb" || !first || !second) {
      throw new Error(`Unsupported color-mix() expression in Mermaid SVG: ${contents}`);
    }
    return mixCssColors(first, second);
  });
}

function materializeMermaidSvg(svg: string, colors: DiagramColors): string {
  const variables = new Map<string, string>([
    ["--bg", colors.bg],
    ["--fg", colors.fg],
  ]);
  for (const [name, value] of [
    ["--line", colors.line],
    ["--accent", colors.accent],
    ["--muted", colors.muted],
    ["--surface", colors.surface],
    ["--border", colors.border],
  ] as const) {
    if (value) variables.set(name, value);
  }

  const definitions = new Map<string, string>();
  const collectDefinitions = (cssText: string): void => {
    for (const match of cssText.matchAll(/(--[A-Za-z0-9_-]+)\s*:\s*([^;{}]+);?/g)) {
      if (match[1] && match[2] && !variables.has(match[1])) {
        definitions.set(match[1], match[2].trim());
      }
    }
  };
  for (const match of svg.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    if (match[1]) collectDefinitions(match[1]);
  }
  for (const match of svg.matchAll(/\bstyle="([^"]*)"/gi)) {
    if (match[1]) collectDefinitions(match[1]);
  }

  for (let attempt = 0; definitions.size > 0 && attempt < 100; attempt += 1) {
    let progress = false;
    for (const [name, value] of definitions) {
      try {
        variables.set(name, resolveCssValue(value, variables));
        definitions.delete(name);
        progress = true;
      } catch {
        // A definition may depend on another custom property declared later in the SVG.
      }
    }
    if (!progress) break;
  }
  if (definitions.size > 0) {
    throw new Error(`Unable to resolve Mermaid SVG colors: ${[...definitions.keys()].join(", ")}`);
  }

  // Only resolve CSS functions inside <style> blocks and SVG tag attributes, leaving diagram text nodes untouched.
  const materializedStyles = svg.replace(
    /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi,
    (_full, open: string, cssBody: string, close: string) => {
      const resolved = resolveCssValue(cssBody, variables).replace(/\s*@import\s+url\([^)]*\);/g, "");
      if (resolved.includes("var(") || resolved.includes("color-mix(")) {
        throw new Error("Mermaid SVG still contains unresolved dynamic colors.");
      }
      return `${open}${resolved}${close}`;
    },
  );
  const materialized = materializedStyles.replace(/<[a-zA-Z][^>]*>/g, (tag) =>
    tag.replace(
      /\b(style|fill|stroke|color|stop-color|flood-color|lighting-color)="([^"]*)"/gi,
      (_attrFull, name: string, value: string) => {
        const resolved = resolveCssValue(value, variables);
        if (resolved.includes("var(") || resolved.includes("color-mix(")) {
          throw new Error("Mermaid SVG still contains unresolved dynamic colors.");
        }
        return `${name}="${resolved}"`;
      },
    ),
  );
  return materialized.replace(
    /(<svg\b[^>]*>)/,
    `$1\n<rect x="0" y="0" width="100%" height="100%" fill="${colors.bg}" />`,
  );
}

async function highlightCode(
  value: string,
  language: string | undefined,
  theme: CodeHighlightTheme,
  diagnostics: Diagnostic[],
  article: ParsedArticle,
  node: Code,
): Promise<PreparedCodeBlock> {
  const highlighter = await highlighterPromise;
  const resolvedTheme = highlighter.getTheme(theme.id);
  const colors = {
    foreground: resolvedTheme.fg || "#24292f",
    background: resolvedTheme.bg || "#ffffff",
  };
  const normalizedLanguage = language?.trim().toLocaleLowerCase();
  if (!normalizedLanguage) return plainCodeBlock(value, colors);
  if (value.length > MAX_HIGHLIGHTED_CODE_CHARS) {
    diagnostics.push({
      code: "CODE_HIGHLIGHT_SKIPPED",
      severity: "warning",
      message: `Code block exceeds ${MAX_HIGHLIGHTED_CODE_CHARS} characters and was rendered without syntax highlighting.`,
      location: diagnosticLocation(article, node),
    });
    return plainCodeBlock(value, colors, normalizedLanguage);
  }
  if (!knownLanguage(normalizedLanguage)) {
    diagnostics.push({
      code: "CODE_LANGUAGE_UNSUPPORTED",
      severity: "warning",
      message: `Shiki does not recognize code language: ${normalizedLanguage}`,
      location: diagnosticLocation(article, node),
      hint: "Use a Shiki bundled language ID or omit the fenced code language.",
    });
    return plainCodeBlock(value, colors, normalizedLanguage);
  }

  await highlighter.loadLanguage(normalizedLanguage as keyof typeof bundledLanguages);
  const result = highlighter.codeToTokens(value, {
    lang: normalizedLanguage as keyof typeof bundledLanguages,
    theme: theme.id,
    tokenizeMaxLineLength: 20_000,
    tokenizeTimeLimit: 500,
  });
  return {
    kind: "code",
    language: normalizedLanguage,
    foreground: result.fg || colors.foreground,
    background: result.bg || colors.background,
    lines: result.tokens.map((line) =>
      line.map((token) => ({
        content: token.content,
        ...(token.color ? { color: token.color } : {}),
        ...(token.bgColor ? { backgroundColor: token.bgColor } : {}),
        ...(token.fontStyle === undefined ? {} : { fontStyle: token.fontStyle }),
      })),
    ),
  };
}

async function renderMermaidAsset(
  article: ParsedArticle,
  node: Code,
  index: number,
  theme: CodeHighlightTheme,
): Promise<ResolvedAsset> {
  const highlighter = await highlighterPromise;
  const colors = fromShikiTheme(highlighter.getTheme(theme.id));
  const svg = materializeMermaidSvg(
    renderMermaidSVG(node.value, {
      ...colors,
      font: "Inter",
      padding: 36,
      transparent: true,
    }),
    colors,
  );
  const bytes = new Uint8Array(
    await sharp(Buffer.from(svg), { density: 144 })
      .resize({ width: 1600, withoutEnlargement: true })
      .flatten({ background: colors.bg })
      .png({ compressionLevel: 9 })
      .toBuffer(),
  );
  const sourceHash = sha256(
    `${article.manuscript.sourcePath}:${node.position?.start.offset ?? index}:${node.value}`,
  ).slice(0, 12);
  const id = `diagram-${index}-${sourceHash}`;
  return {
    id,
    source: `mermaid:${index + 1}`,
    origin: "article",
    purpose: "inline",
    alt: node.meta?.trim().slice(0, 120) || "Mermaid 图表",
    hash: sha256(bytes),
    mimeType: "image/png",
    bytes,
    filename: `${id}.png`,
    transformKey: `beautiful-mermaid-png-v2:${theme.id}`,
  };
}

async function renderLatexAsset(
  article: ParsedArticle,
  node: Math | InlineMath,
  index: number,
): Promise<PreparedLatexFormula> {
  const display = node.type === "math";
  const rendered = await renderLatexPng(node.value, display);
  const sourceHash = sha256(
    `${article.manuscript.sourcePath}:${node.position?.start.offset ?? index}:${node.value}:${display}`,
  ).slice(0, 12);
  const id = `formula-${index}-${sourceHash}`;
  const bytes = rendered.bytes;
  const asset: ResolvedAsset = {
    id,
    source: `latex:${display ? "block" : "inline"}:${index + 1}`,
    origin: "article",
    purpose: "inline",
    alt: `LaTeX: ${node.value.replaceAll(/\s+/g, " ").trim().slice(0, 500)}`,
    hash: sha256(bytes),
    mimeType: "image/png",
    bytes,
    filename: `${id}.png`,
    transformKey: `mathjax-${rendered.engineVersion}-svg-png-v1`,
  };
  return {
    kind: "math",
    asset,
    display,
    width: rendered.width,
    verticalAlign: rendered.verticalAlign,
  };
}

export function listCodeHighlightThemes(locale: SupportedLocale = "zh-CN"): CodeHighlightTheme[] {
  const t = createTranslator(locale, codeThemeMessages);
  return codeThemeIds.map((id) => ({
    id,
    name: codeThemeNames[id],
    description: t(id),
  }));
}

export function resolveCodeHighlightTheme(
  reference: string,
  locale: SupportedLocale = "zh-CN",
): CodeHighlightTheme {
  const id = reference.trim();
  const theme = listCodeHighlightThemes(locale).find((candidate) => candidate.id === id);
  if (!theme || !codeThemeIdSet.has(id)) {
    throw new FaFaError("CONFIG_INVALID", `Unknown built-in Shiki code theme: ${reference}`);
  }
  return { ...theme };
}

export async function prepareWechatRichContent(
  article: ParsedArticle,
  codeThemeReference = "github-light",
): Promise<WechatRenderPreparation> {
  const codeTheme = resolveCodeHighlightTheme(codeThemeReference);
  const nodes: Array<Code | Math | InlineMath> = [];
  walk(article.tree, (node) => {
    if (node.type === "code" || node.type === "math" || node.type === "inlineMath") {
      nodes.push(node as Code | Math | InlineMath);
    }
  });

  const blocks = new Map<Node, PreparedRichBlock>();
  const assets: ResolvedAsset[] = [];
  const diagnostics: Diagnostic[] = [];
  let mermaidIndex = 0;
  let latexIndex = 0;

  for (const node of nodes) {
    if (node.type === "math" || node.type === "inlineMath") {
      if (latexIndex >= MAX_LATEX_FORMULAS || node.value.length > MAX_LATEX_CHARS) {
        diagnostics.push({
          code: "LATEX_LIMIT_EXCEEDED",
          severity: "error",
          message:
            latexIndex >= MAX_LATEX_FORMULAS
              ? `An article may contain at most ${MAX_LATEX_FORMULAS} LaTeX formulas.`
              : `LaTeX source exceeds ${MAX_LATEX_CHARS} characters.`,
          location: diagnosticLocation(article, node),
        });
        latexIndex += 1;
        continue;
      }
      try {
        const formula = await renderLatexAsset(article, node, latexIndex);
        assets.push(formula.asset);
        blocks.set(node, formula);
      } catch (error) {
        diagnostics.push({
          code: "LATEX_RENDER_FAILED",
          severity: "error",
          message: `Unable to render LaTeX formula: ${
            error instanceof Error ? error.message : String(error)
          }`,
          location: diagnosticLocation(article, node),
          hint: "Check the LaTeX math syntax and use MathJax base, AMS, or newcommand features.",
        });
      }
      latexIndex += 1;
      continue;
    }

    const codeLang = node.lang?.trim().toLocaleLowerCase();
    if (codeLang === "miniprogram" || codeLang === "wechat-miniprogram") {
      continue;
    }

    if (codeLang !== "mermaid") {
      blocks.set(
        node,
        await highlightCode(node.value, node.lang ?? undefined, codeTheme, diagnostics, article, node),
      );
      continue;
    }

    if (mermaidIndex >= MAX_MERMAID_BLOCKS || node.value.length > MAX_MERMAID_CHARS) {
      diagnostics.push({
        code: "MERMAID_LIMIT_EXCEEDED",
        severity: "error",
        message:
          mermaidIndex >= MAX_MERMAID_BLOCKS
            ? `An article may contain at most ${MAX_MERMAID_BLOCKS} Mermaid diagrams.`
            : `Mermaid source exceeds ${MAX_MERMAID_CHARS} characters.`,
        location: diagnosticLocation(article, node),
      });
      blocks.set(node, await highlightCode(node.value, "mermaid", codeTheme, diagnostics, article, node));
      mermaidIndex += 1;
      continue;
    }

    try {
      const asset = await renderMermaidAsset(article, node, mermaidIndex, codeTheme);
      assets.push(asset);
      blocks.set(node, {
        kind: "mermaid",
        asset,
        alt: asset.alt ?? "Mermaid 图表",
      });
    } catch (error) {
      diagnostics.push({
        code: "MERMAID_RENDER_FAILED",
        severity: "error",
        message: `Unable to render Mermaid diagram: ${
          error instanceof Error ? error.message : String(error)
        }`,
        location: diagnosticLocation(article, node),
        hint: "Check the Mermaid syntax and use a supported diagram type.",
      });
      blocks.set(node, await highlightCode(node.value, "mermaid", codeTheme, diagnostics, article, node));
    }
    mermaidIndex += 1;
  }

  return { codeTheme, blocks, assets, diagnostics };
}
