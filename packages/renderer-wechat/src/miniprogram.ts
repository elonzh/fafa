import type {
  AssetReference,
  Diagnostic,
  MiniProgramProfile,
  MiniProgramRegistry,
  MiniProgramServiceType,
} from "@fafa/domain";
import type { ParsedArticle } from "@fafa/markdown";
import type { Code, Link, Node } from "mdast";
import sharp from "sharp";

export interface ResolvedMiniProgramCard {
  appId: string;
  path: string;
  title: string;
  imageAssetId?: string;
  nickname?: string;
  serviceType: MiniProgramServiceType;
}

export interface ResolvedMiniProgramLink {
  kind: "text" | "image";
  appId: string;
  path: string;
  nickname?: string;
  fallbackUrl?: string;
  serviceType: MiniProgramServiceType;
}

export interface MiniProgramResolution {
  cards: ReadonlyMap<Code, ResolvedMiniProgramCard>;
  links: ReadonlyMap<Link, ResolvedMiniProgramLink>;
  diagnostics: Diagnostic[];
  hashPayload: unknown[];
}

const RECOMMENDED_CARD_ASPECT_RATIO = 5 / 4;
const CARD_ASPECT_RATIO_TOLERANCE = 0.08;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function leaf(value: string): string {
  return `<span leaf="">${escapeHtml(value)}</span>`;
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

function normalizePath(value: string | undefined): string {
  return value ? value.trim().replace(/^\/+/, "") : "";
}

function resolvePagePath(
  inlinePath: string | undefined,
  profile: MiniProgramProfile | undefined,
): { path: string; error?: string } {
  if (!inlinePath) return { path: normalizePath(profile?.path) };
  if (inlinePath.startsWith("?")) {
    const basePath = normalizePath(profile?.path);
    if (!basePath) {
      return {
        path: "",
        error: "Query-only Mini Program path requires a default path on the referenced alias.",
      };
    }
    const merged = new URL(basePath, "https://miniprogram.invalid/");
    for (const [key, value] of new URLSearchParams(inlinePath)) {
      merged.searchParams.append(key, value);
    }
    return { path: `${merged.pathname.replace(/^\/+/, "")}${merged.search}` };
  }
  return { path: normalizePath(inlinePath) };
}

async function checkCardImageAspectRatio(
  article: ParsedArticle,
  node: Code,
  asset: AssetReference | undefined,
  diagnostics: Diagnostic[],
): Promise<void> {
  if (!asset || !("bytes" in asset) || !(asset.bytes instanceof Uint8Array)) return;
  try {
    const metadata = await sharp(asset.bytes).metadata();
    if (!metadata.width || !metadata.height) return;
    const ratio = metadata.width / metadata.height;
    if (Math.abs(ratio - RECOMMENDED_CARD_ASPECT_RATIO) > CARD_ASPECT_RATIO_TOLERANCE) {
      diagnostics.push({
        code: "MINIPROGRAM_CARD_IMAGE_ASPECT_RATIO",
        severity: "warning",
        message: `Mini Program card image is ${metadata.width}x${metadata.height} (aspect ratio ${ratio.toFixed(2)}:1); WeChat recommends 5:4 (e.g. 1080x864).`,
        location: diagnosticLocation(article, node),
        hint: "Use a 5:4 cover image to avoid WeChat draft API 45166 invalid content errors.",
      });
    }
  } catch {
    // Asset format validation is handled by @fafa/assets.
  }
}

export async function resolveMiniProgramEmbeds(
  article: ParsedArticle,
  miniprograms: MiniProgramRegistry,
  assets: ReadonlyMap<string, AssetReference>,
): Promise<MiniProgramResolution> {
  const cards = new Map<Code, ResolvedMiniProgramCard>();
  const links = new Map<Link, ResolvedMiniProgramLink>();
  const diagnostics: Diagnostic[] = [];
  const hashPayload: unknown[] = [];

  for (const [node, card] of article.miniProgramCards) {
    const loc = diagnosticLocation(article, node);
    const profile = card.ref ? miniprograms[card.ref] : card.appId ? miniprograms[card.appId] : undefined;
    if (card.ref && !profile) {
      diagnostics.push({
        code: "MINIPROGRAM_ALIAS_NOT_FOUND",
        severity: "error",
        message: `Unknown Mini Program alias: ${card.ref}`,
        location: loc,
        hint: `Define "miniprograms.${card.ref}" in fafa.config.yaml or specify appId directly.`,
      });
      continue;
    }

    const appId = card.appId ?? profile?.appId;
    if (!appId) continue;

    const resolvedPath = resolvePagePath(card.path, profile);
    if (resolvedPath.error) {
      diagnostics.push({
        code: "MINIPROGRAM_CARD_INVALID",
        severity: "error",
        message: resolvedPath.error,
        location: loc,
      });
      continue;
    }

    const nickname = card.nickname ?? profile?.nickname;
    const serviceType = card.serviceType ?? profile?.serviceType ?? 0;
    const resolved: ResolvedMiniProgramCard = {
      appId,
      path: resolvedPath.path,
      title: card.title,
      ...(card.imageAssetId ? { imageAssetId: card.imageAssetId } : {}),
      ...(nickname ? { nickname } : {}),
      serviceType,
    };
    cards.set(node, resolved);
    hashPayload.push({ kind: "card", ...resolved });

    if (card.imageAssetId) {
      await checkCardImageAspectRatio(article, node, assets.get(card.imageAssetId), diagnostics);
    }
  }

  for (const [node, link] of article.miniProgramLinks) {
    const loc = diagnosticLocation(article, node);
    const profile = link.ref ? miniprograms[link.ref] : link.appId ? miniprograms[link.appId] : undefined;
    if (link.ref && !profile) {
      diagnostics.push({
        code: "MINIPROGRAM_ALIAS_NOT_FOUND",
        severity: "error",
        message: `Unknown Mini Program alias: ${link.ref}`,
        location: loc,
        hint: `Define "miniprograms.${link.ref}" in fafa.config.yaml or use miniprogram://<appId>/<path>.`,
      });
      continue;
    }

    const appId = link.appId ?? profile?.appId;
    if (!appId) continue;

    const resolvedPath = resolvePagePath(link.path, profile);
    if (resolvedPath.error) {
      diagnostics.push({
        code: "MINIPROGRAM_LINK_INVALID",
        severity: "error",
        message: resolvedPath.error,
        location: loc,
      });
      continue;
    }

    const nickname = link.nickname ?? profile?.nickname;
    const serviceType = profile?.serviceType ?? 0;
    const resolved: ResolvedMiniProgramLink = {
      kind: link.kind,
      appId,
      path: resolvedPath.path,
      ...(nickname ? { nickname } : {}),
      ...(profile?.fallbackUrl ? { fallbackUrl: profile.fallbackUrl } : {}),
      serviceType,
    };
    links.set(node, resolved);
    hashPayload.push(resolved);
  }

  return { cards, links, diagnostics, hashPayload };
}

function linkAttributes(link: ResolvedMiniProgramLink): string[] {
  return [
    `data-miniprogram-appid="${escapeHtml(link.appId)}"`,
    `data-miniprogram-path="${escapeHtml(link.path)}"`,
    ...(link.nickname ? [`data-miniprogram-nickname="${escapeHtml(link.nickname)}"`] : []),
    `data-miniprogram-type="${link.kind}"`,
    `data-miniprogram-servicetype="${link.serviceType}"`,
    `href="${escapeHtml(link.fallbackUrl ?? "")}"`,
  ];
}

function previewTooltip(label: string, path: string): string {
  return path ? `小程序: ${label} (${path})` : `小程序: ${label}`;
}

export function renderMiniProgramTextLink(
  link: ResolvedMiniProgramLink,
  innerHtml: string,
  location: string,
  final: boolean,
): string {
  const attrs = linkAttributes(link);
  if (final) {
    return `<a class="fafa-link" ${attrs.join(" ")}>${innerHtml}</a>`;
  }
  const label = link.nickname ?? link.appId;
  const badge =
    '<span style="display: inline-block; width: 0.62em; height: 0.62em; border-radius: 50%; background-color: #07c160; margin-right: 0.28em; vertical-align: 0.06em;"></span>';
  return `<a class="fafa-link"${location} ${attrs.join(" ")} title="${escapeHtml(previewTooltip(label, link.path))}">${badge}${innerHtml}</a>`;
}

export function renderMiniProgramImageLink(
  link: ResolvedMiniProgramLink,
  imageHtml: string,
  captionHtml: string | undefined,
  location: string,
  standalone: boolean,
  final: boolean,
): string {
  const attrs = linkAttributes(link);
  const label = link.nickname ?? link.appId;
  const titleAttr = final ? "" : ` title="${escapeHtml(previewTooltip(label, link.path))}"`;
  const anchorStyle = standalone ? ' style="display: block; text-decoration: none;"' : "";
  const anchor = `<a ${attrs.join(" ")}${anchorStyle}${titleAttr}>${imageHtml}</a>`;

  if (!standalone) return anchor;

  if (final) {
    return captionHtml
      ? `<section class="fafa-image-figure">${anchor}${captionHtml}</section>`
      : `<p class="fafa-paragraph">${anchor}</p>`;
  }

  const footer = `<p style="margin: 0.45em 0 0; color: #576b95; font-size: 0.8em; line-height: 1.5; text-align: center;">${leaf(`小程序 · ${label}`)}</p>`;
  return `<section class="fafa-image-figure"${location}>${anchor}${captionHtml ?? ""}${footer}</section>`;
}

export function renderMiniProgramCard(
  card: ResolvedMiniProgramCard,
  imageUrl: string,
  location: string,
  final: boolean,
): string {
  const attrs = [
    `data-miniprogram-appid="${escapeHtml(card.appId)}"`,
    `data-miniprogram-path="${escapeHtml(card.path)}"`,
    `data-miniprogram-title="${escapeHtml(card.title)}"`,
    `data-miniprogram-imageurl="${escapeHtml(imageUrl)}"`,
    `data-miniprogram-type="card"`,
    `data-miniprogram-servicetype="${card.serviceType}"`,
    ...(card.nickname ? [`data-miniprogram-nickname="${escapeHtml(card.nickname)}"`] : []),
  ];

  if (final) {
    return `<mp-common-miniprogram ${attrs.join(" ")}></mp-common-miniprogram>`;
  }

  const label = card.nickname ?? card.appId;
  const footerText = card.path ? `小程序 · ${card.path}` : "小程序";
  const badge =
    '<span style="display: inline-block; width: 10px; height: 10px; border: 2px solid #07c160; border-radius: 50%; margin-right: 6px; vertical-align: -1px; box-sizing: border-box;"></span>';
  return [
    `<section${location} ${attrs.join(" ")} style="max-width: 300px; margin: 1.4em auto; border: 1px solid #e5e7eb; border-radius: 8px; overflow: hidden; background-color: #ffffff; text-align: left;">`,
    `<p style="margin: 0; padding: 10px 12px 6px; font-size: 12px; color: #576b95; line-height: 1.4;">${badge}${leaf(label)}</p>`,
    `<p style="margin: 0; padding: 0 12px 10px; font-size: 15px; font-weight: 600; color: #111827; line-height: 1.45;">${leaf(card.title)}</p>`,
    `<img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(card.title)}" style="display: block; width: 100%; aspect-ratio: 5 / 4; object-fit: cover; margin: 0; border-top: 1px solid #f3f4f6; border-bottom: 1px solid #f3f4f6;">`,
    `<p style="margin: 0; padding: 8px 12px; font-size: 11px; color: #6b7280; background-color: #fafafa; line-height: 1.4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${leaf(footerText)}</p>`,
    "</section>",
  ].join("");
}
