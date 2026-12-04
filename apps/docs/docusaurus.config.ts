import type { Options as DocsOptions } from "@docusaurus/plugin-content-docs";
import type * as Preset from "@docusaurus/preset-classic";
import type { Config } from "@docusaurus/types";
import { themes as prismThemes } from "prism-react-renderer";

function normalizeBaseUrl(value: string): string {
  const withLeadingSlash = value.startsWith("/") ? value : `/${value}`;
  return withLeadingSlash.endsWith("/") ? withLeadingSlash : `${withLeadingSlash}/`;
}

const baseUrl = normalizeBaseUrl(process.env.FAFA_DOCS_BASE ?? "/");
const repositoryUrl = "https://github.com/elonzh/fafa";

const editUrl: NonNullable<DocsOptions["editUrl"]> = ({ locale, docPath }) => {
  const source =
    locale === "en"
      ? `apps/docs/i18n/en/docusaurus-plugin-content-docs/current/${docPath}`
      : `apps/docs/docs/${docPath}`;
  return `${repositoryUrl}/edit/main/${source}`;
};

const config: Config = {
  title: "发发 FaFa",
  tagline: "本地优先的微信公众号 Markdown 工具箱",
  favicon: "img/fafa.svg",
  url: process.env.FAFA_DOCS_URL ?? "https://elonzh.github.io",
  baseUrl,
  organizationName: "elonzh",
  projectName: "fafa",
  trailingSlash: false,
  onBrokenLinks: "throw",
  markdown: {
    hooks: {
      onBrokenMarkdownLinks: "throw",
      onBrokenMarkdownImages: "throw",
    },
  },
  i18n: {
    defaultLocale: "zh-CN",
    locales: ["zh-CN", "en"],
    localeConfigs: {
      "zh-CN": { label: "简体中文", htmlLang: "zh-CN" },
      en: { label: "English", htmlLang: "en" },
    },
  },
  presets: [
    [
      "classic",
      {
        docs: {
          path: "docs",
          routeBasePath: "/",
          sidebarPath: "./sidebars.ts",
          editUrl,
          showLastUpdateTime: true,
        },
        blog: false,
        theme: {
          customCss: "./src/css/custom.css",
        },
        sitemap: {
          lastmod: "date",
          changefreq: "weekly",
          priority: 0.5,
        },
      } satisfies Preset.Options,
    ],
  ],
  themes: [
    [
      "@easyops-cn/docusaurus-search-local",
      {
        hashed: true,
        language: ["zh", "en"],
        indexBlog: false,
        indexDocs: true,
        indexPages: true,
        docsRouteBasePath: "/",
        searchResultLimits: 8,
        searchResultContextMaxLength: 80,
      },
    ],
  ],
  themeConfig: {
    metadata: [{ name: "theme-color", content: "#0f766e" }],
    colorMode: {
      respectPrefersColorScheme: true,
    },
    navbar: {
      title: "发发 FaFa",
      logo: {
        alt: "FaFa",
        src: "img/fafa.svg",
      },
      items: [
        { to: "/guide/getting-started", label: "指南", position: "left" },
        { to: "/reference/configuration", label: "参考", position: "left" },
        { to: "/maintainers/releasing", label: "维护", position: "left" },
        { type: "localeDropdown", position: "right" },
        {
          href: repositoryUrl,
          label: "GitHub",
          position: "right",
        },
      ],
    },
    footer: {
      style: "dark",
      links: [
        {
          title: "文档",
          items: [
            { label: "快速开始", to: "/guide/getting-started" },
            { label: "项目配置", to: "/reference/configuration" },
          ],
        },
        {
          title: "项目",
          items: [
            { label: "GitHub", href: repositoryUrl },
            { label: "发布", href: `${repositoryUrl}/releases` },
          ],
        },
      ],
      copyright: `Copyright © ${new Date().getFullYear()} FaFa contributors.`,
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
      additionalLanguages: ["bash", "yaml"],
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
