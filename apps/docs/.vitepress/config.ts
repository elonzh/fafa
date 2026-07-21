import { defineConfig, type DefaultTheme } from "vitepress";

function normalizeBase(base: string): string {
  const withLeadingSlash = base.startsWith("/") ? base : `/${base}`;
  return withLeadingSlash.endsWith("/") ? withLeadingSlash : `${withLeadingSlash}/`;
}

const base = normalizeBase(process.env.FAFA_DOCS_BASE ?? "/");

const chineseTheme: DefaultTheme.Config = {
  logo: "/fafa.svg",
  nav: [
    { text: "指南", link: "/guide/getting-started" },
    { text: "参考", link: "/reference/configuration" },
    { text: "English", link: "/en/" },
  ],
  sidebar: {
    "/guide/": [{ text: "使用指南", items: [{ text: "快速开始", link: "/guide/getting-started" }] }],
    "/reference/": [{ text: "参考手册", items: [{ text: "项目配置", link: "/reference/configuration" }] }],
  },
  editLink: {
    pattern: "https://github.com/elonzh/fafa/edit/main/apps/docs/:path",
    text: "在 GitHub 上编辑此页",
  },
  lastUpdated: { text: "最后更新于" },
  docFooter: { prev: "上一篇", next: "下一篇" },
  outline: { label: "本页目录" },
  returnToTopLabel: "返回顶部",
  sidebarMenuLabel: "菜单",
  darkModeSwitchLabel: "外观",
  langMenuLabel: "切换语言",
  socialLinks: [{ icon: "github", link: "https://github.com/elonzh/fafa" }],
  search: {
    provider: "local",
    options: {
      translations: {
        button: { buttonText: "搜索文档", buttonAriaLabel: "搜索文档" },
        modal: {
          noResultsText: "没有找到相关结果",
          resetButtonTitle: "清除查询条件",
          footer: { selectText: "选择", navigateText: "切换", closeText: "关闭" },
        },
      },
    },
  },
};

const englishTheme: DefaultTheme.Config = {
  logo: "/fafa.svg",
  nav: [
    { text: "Guide", link: "/en/guide/getting-started" },
    { text: "Reference", link: "/en/reference/configuration" },
    { text: "简体中文", link: "/" },
  ],
  sidebar: {
    "/en/guide/": [
      { text: "Guide", items: [{ text: "Getting started", link: "/en/guide/getting-started" }] },
    ],
    "/en/reference/": [
      { text: "Reference", items: [{ text: "Configuration", link: "/en/reference/configuration" }] },
    ],
  },
  editLink: {
    pattern: "https://github.com/elonzh/fafa/edit/main/apps/docs/:path",
    text: "Edit this page on GitHub",
  },
  socialLinks: [{ icon: "github", link: "https://github.com/elonzh/fafa" }],
  search: { provider: "local" },
};

export default defineConfig({
  base,
  title: "发发 FaFa",
  description: "本地优先的微信公众号 Markdown 工具箱",
  lang: "zh-CN",
  cleanUrls: true,
  lastUpdated: true,
  sitemap: { hostname: "https://elonzh.github.io/fafa/" },
  head: [["meta", { name: "theme-color", content: "#0f766e" }]],
  locales: {
    root: { label: "简体中文", lang: "zh-CN", themeConfig: chineseTheme },
    en: {
      label: "English",
      lang: "en",
      link: "/en/",
      title: "FaFa",
      description: "A local-first Markdown toolbox for WeChat Official Accounts",
      themeConfig: englishTheme,
    },
  },
  themeConfig: chineseTheme,
});
