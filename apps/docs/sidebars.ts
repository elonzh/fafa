import type { SidebarsConfig } from "@docusaurus/plugin-content-docs";

const sidebars: SidebarsConfig = {
  docsSidebar: [
    {
      type: "category",
      label: "使用指南",
      items: [
        "guide/getting-started",
        "guide/installation",
        "guide/content-library",
        "guide/markdown",
        "guide/obsidian",
        "guide/desktop",
        "guide/vscode",
      ],
    },
    {
      type: "category",
      label: "参考手册",
      items: [
        "reference/configuration",
        "reference/frontmatter",
        "reference/cli",
        "reference/themes",
        "reference/troubleshooting",
      ],
    },
    {
      type: "category",
      label: "维护者",
      items: ["maintainers/releasing"],
    },
  ],
};

export default sidebars;
