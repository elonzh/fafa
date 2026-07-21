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
    { text: "维护", link: "/maintainers/releasing" },
    { text: "English", link: "/en/" },
  ],
  sidebar: {
    "/guide/": [
      {
        text: "使用指南",
        items: [
          { text: "快速开始", link: "/guide/getting-started" },
          { text: "安装", link: "/guide/installation" },
          { text: "内容目录", link: "/guide/content-library" },
          { text: "Markdown", link: "/guide/markdown" },
          { text: "Obsidian", link: "/guide/obsidian" },
          { text: "桌面端", link: "/guide/desktop" },
          { text: "VS Code", link: "/guide/vscode" },
        ],
      },
    ],
    "/reference/": [
      {
        text: "参考手册",
        items: [
          { text: "项目配置", link: "/reference/configuration" },
          { text: "Front matter", link: "/reference/frontmatter" },
          { text: "CLI", link: "/reference/cli" },
          { text: "主题", link: "/reference/themes" },
          { text: "故障排查", link: "/reference/troubleshooting" },
        ],
      },
    ],
    "/maintainers/": [{ text: "维护者", items: [{ text: "发布流程", link: "/maintainers/releasing" }] }],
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
    { text: "Maintainers", link: "/en/maintainers/releasing" },
    { text: "简体中文", link: "/" },
  ],
  sidebar: {
    "/en/guide/": [
      {
        text: "Guide",
        items: [
          { text: "Getting started", link: "/en/guide/getting-started" },
          { text: "Installation", link: "/en/guide/installation" },
          { text: "Content directories", link: "/en/guide/content-library" },
          { text: "Markdown", link: "/en/guide/markdown" },
          { text: "Obsidian", link: "/en/guide/obsidian" },
          { text: "Desktop", link: "/en/guide/desktop" },
          { text: "VS Code", link: "/en/guide/vscode" },
        ],
      },
    ],
    "/en/reference/": [
      {
        text: "Reference",
        items: [
          { text: "Configuration", link: "/en/reference/configuration" },
          { text: "Front matter", link: "/en/reference/frontmatter" },
          { text: "CLI", link: "/en/reference/cli" },
          { text: "Themes", link: "/en/reference/themes" },
          { text: "Troubleshooting", link: "/en/reference/troubleshooting" },
        ],
      },
    ],
    "/en/maintainers/": [
      { text: "Maintainers", items: [{ text: "Releasing", link: "/en/maintainers/releasing" }] },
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
