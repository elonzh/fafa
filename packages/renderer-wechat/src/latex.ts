import { createRequire } from "node:module";
import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import sharp from "sharp";

interface MathJaxAdaptor {
  serializeXML(node: unknown): string;
  tags(node: unknown, name: string): unknown[];
}

interface MathJaxApi {
  version: string;
  startup: {
    adaptor: MathJaxAdaptor;
  };
  tex2svgPromise(
    source: string,
    options: {
      display: boolean;
      em: number;
      ex: number;
      containerWidth: number;
    },
  ): Promise<unknown>;
}

interface MathJaxPackage {
  init(configuration: Record<string, unknown>): Promise<MathJaxApi | undefined>;
}

const requireFromHere = createRequire(import.meta.url);
let requireFromMathJax: NodeRequire | undefined;

function getMathJaxRequire(): NodeRequire {
  requireFromMathJax ??= createRequire(requireFromHere.resolve("mathjax/package.json"));
  return requireFromMathJax;
}

function windowsPathToFileUrl(filePath: string): string {
  const normalized = filePath.replace(/^[/\\]+/, "");
  return process.platform === "win32"
    ? pathToFileURL(normalized).href
    : pathToFileURL(`/${normalized.replaceAll("\\", "/")}`).href;
}

export function resolveMathJaxModuleUrl(
  specifier: string,
  resolveFromMathJax: (request: string) => string = (request) => getMathJaxRequire().resolve(request),
): string {
  if (/^(?:file|node|data):/i.test(specifier)) return specifier;
  if (/^[/\\]?[a-zA-Z]:[/\\]/.test(specifier)) {
    return windowsPathToFileUrl(specifier);
  }
  if (isAbsolute(specifier)) {
    return pathToFileURL(specifier).href;
  }
  try {
    const resolved = resolveFromMathJax(specifier);
    return /^[/\\]?[a-zA-Z]:[/\\]/.test(resolved)
      ? windowsPathToFileUrl(resolved)
      : pathToFileURL(resolved).href;
  } catch {
    return specifier;
  }
}

function loadMathJaxModule(specifier: string): Promise<unknown> {
  return import(resolveMathJaxModuleUrl(specifier));
}

export interface RenderedLatex {
  bytes: Uint8Array;
  width: number;
  height: number;
  verticalAlign: number;
  engineVersion: string;
}

const LOGICAL_EM_PIXELS = 16;
const LOGICAL_EX_PIXELS = 8;
const RASTER_SCALE = 2;
const CONTAINER_WIDTH_PIXELS = 720;
const MAX_RASTER_WIDTH = 4096;
const MAX_RASTER_HEIGHT = 2048;
const FORMULA_COLOR = "#24292f";

let mathJaxPromise: Promise<MathJaxApi | undefined> | undefined;
let renderQueue = Promise.resolve();

async function initMathJax(): Promise<MathJaxApi | undefined> {
  // MathJax 4.1's CJS bundle leaves Windows drive paths without file:// while invoking ESM import().
  // Pre-seed globalThis.MathJax.loader.require before importing "mathjax" so both Loader and asyncLoad use file:// URLs.
  const globalScope = globalThis as { MathJax?: Record<string, unknown> };
  const existingConfig = globalScope.MathJax ?? {};
  const existingLoader =
    existingConfig.loader && typeof existingConfig.loader === "object"
      ? (existingConfig.loader as Record<string, unknown>)
      : {};
  globalScope.MathJax = {
    ...existingConfig,
    loader: {
      ...existingLoader,
      require: loadMathJaxModule,
    },
  };

  // @ts-expect-error -- MathJax 4.1 does not publish TypeScript declarations.
  const imported = (await import("mathjax")) as { default?: MathJaxPackage } & Partial<MathJaxPackage>;
  const mathJaxPackage = (imported.default ?? imported) as MathJaxPackage;
  return mathJaxPackage.init({
    loader: {
      load: ["input/tex-base", "[tex]/ams", "[tex]/newcommand", "output/svg"],
      require: loadMathJaxModule,
    },
    tex: {
      packages: ["base", "ams", "newcommand"],
      maxBuffer: 10_000,
      maxTemplateSubtitutions: 1_000,
      processRefs: false,
      tags: "none",
      formatError(_jax: unknown, error: unknown) {
        throw error;
      },
    },
    svg: {
      fontCache: "none",
    },
    output: {
      linebreaks: {
        inline: false,
      },
    },
  });
}

function getMathJax(): Promise<MathJaxApi | undefined> {
  mathJaxPromise ??= initMathJax();
  return mathJaxPromise;
}

function svgMetrics(svg: string): {
  width: number;
  height: number;
  verticalAlign: number;
} {
  const viewBox = /viewBox="(-?[\d.]+)\s+(-?[\d.]+)\s+([\d.]+)\s+([\d.]+)"/.exec(svg);
  const viewBoxWidth = viewBox?.[3] === undefined ? undefined : Number.parseFloat(viewBox[3]);
  const viewBoxHeight = viewBox?.[4] === undefined ? undefined : Number.parseFloat(viewBox[4]);
  if (
    viewBoxWidth === undefined ||
    viewBoxHeight === undefined ||
    !Number.isFinite(viewBoxWidth) ||
    !Number.isFinite(viewBoxHeight) ||
    viewBoxWidth <= 0 ||
    viewBoxHeight <= 0
  ) {
    throw new Error("MathJax returned an SVG without valid dimensions.");
  }
  const verticalAlignMatch = /vertical-align:\s*(-?[\d.]+)ex/.exec(svg);
  const verticalAlignEx =
    verticalAlignMatch?.[1] === undefined ? undefined : Number.parseFloat(verticalAlignMatch[1]);
  return {
    width: (viewBoxWidth / 1_000) * LOGICAL_EM_PIXELS,
    height: (viewBoxHeight / 1_000) * LOGICAL_EM_PIXELS,
    verticalAlign: (verticalAlignEx ?? 0) * (LOGICAL_EX_PIXELS / LOGICAL_EM_PIXELS),
  };
}

function rasterDimensions(width: number, height: number): { width: number; height: number } {
  const requestedWidth = Math.max(1, width * RASTER_SCALE);
  const requestedHeight = Math.max(1, height * RASTER_SCALE);
  const scale = Math.min(1, MAX_RASTER_WIDTH / requestedWidth, MAX_RASTER_HEIGHT / requestedHeight);
  return {
    width: Math.max(1, Math.round(requestedWidth * scale)),
    height: Math.max(1, Math.round(requestedHeight * scale)),
  };
}

function prepareSvg(svg: string, width: number, height: number): string {
  return svg
    .replace(/\sdata-[A-Za-z0-9:_-]+="[^"]*"/g, "")
    .replaceAll("currentColor", FORMULA_COLOR)
    .replace(/\swidth="[^"]*"/, ` width="${width}"`)
    .replace(/\sheight="[^"]*"/, ` height="${height}"`);
}

async function render(source: string, display: boolean): Promise<RenderedLatex> {
  const mathJax = await getMathJax();
  if (!mathJax) throw new Error("MathJax could not be initialized.");
  const container = await mathJax.tex2svgPromise(source, {
    display,
    em: LOGICAL_EM_PIXELS,
    ex: LOGICAL_EX_PIXELS,
    containerWidth: CONTAINER_WIDTH_PIXELS,
  });
  const svgNode = mathJax.startup.adaptor.tags(container, "svg")[0];
  if (!svgNode) throw new Error("MathJax did not produce an SVG.");
  const svg = mathJax.startup.adaptor.serializeXML(svgNode);
  if (/<(?:script|image|foreignObject)\b|\b(?:href|xlink:href)=/i.test(svg)) {
    throw new Error("MathJax produced an SVG with unsupported external or interactive content.");
  }
  const metrics = svgMetrics(svg);
  const raster = rasterDimensions(metrics.width, metrics.height);
  const bytes = new Uint8Array(
    await sharp(Buffer.from(prepareSvg(svg, raster.width, raster.height)))
      .png({ compressionLevel: 9 })
      .toBuffer(),
  );
  return {
    bytes,
    width: metrics.width,
    height: metrics.height,
    verticalAlign: metrics.verticalAlign,
    engineVersion: mathJax.version,
  };
}

export function renderLatexPng(source: string, display: boolean): Promise<RenderedLatex> {
  const result = renderQueue.then(() => render(source, display));
  renderQueue = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}
