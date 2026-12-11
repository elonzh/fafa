import clsx from "clsx";
import Link from "@docusaurus/Link";
import useBaseUrl from "@docusaurus/useBaseUrl";
import useDocusaurusContext from "@docusaurus/useDocusaurusContext";
import Heading from "@theme/Heading";
import Layout from "@theme/Layout";
import type { ReactNode } from "react";
import styles from "./index.module.css";

type HomeCopy = {
  title: string;
  lead: string;
  description: string;
  primaryAction: string;
  secondaryAction: string;
  features: Array<{ title: string; description: string }>;
};

const copy: Record<"zh-CN" | "en", HomeCopy> = {
  "zh-CN": {
    title: "从 Markdown 到公众号草稿",
    lead: "发发 FaFa",
    description:
      "用已有 Markdown 或 Obsidian 笔记本地预览排版、导出 HTML/PDF/PNG 长图，并在预检与明确确认后送入微信公众号草稿箱。",
    primaryAction: "快速上手",
    secondaryAction: "CLI 与自动化",
    features: [
      {
        title: "本地内容是权威来源",
        description:
          "Markdown、front matter、Obsidian 共享片段与本地素材始终留在你的目录中，绝不被平台反向覆盖。",
      },
      {
        title: "CLI 与本机常驻 Web 工作台",
        description:
          "单一 @elonzh/fafa 包提供命令行与本机常驻多内容库 Web 工作台；需要 AI Agent 编排时可另行安装配套 Skills。",
      },
      {
        title: "只投递草稿",
        description: "预检无微信写入副作用；真实写入需核对构建哈希并明确确认，正式发布始终在公众号后台完成。",
      },
    ],
  },
  en: {
    title: "From Markdown to a WeChat draft",
    lead: "FaFa",
    description:
      "Proof WeChat layouts from existing Markdown or Obsidian notes, export HTML/PDF/PNG, and push to the draft box only after preflight and explicit confirmation.",
    primaryAction: "Get started",
    secondaryAction: "CLI & automation",
    features: [
      {
        title: "Local content stays authoritative",
        description:
          "Markdown, front matter, Obsidian shared snippets and local assets remain in your directory without remote overwrite.",
      },
      {
        title: "CLI & local Web Workbench",
        description:
          "One @elonzh/fafa package delivers the CLI and persistent local multi-library Web Workbench; install companion Agent Skills separately when needed.",
      },
      {
        title: "Drafts only",
        description:
          "Preflight never writes to WeChat; real delivery enforces build-hash confirmation, and final publishing stays in WeChat.",
      },
    ],
  },
};

export default function Home(): ReactNode {
  const { i18n } = useDocusaurusContext();
  const content = copy[i18n.currentLocale === "en" ? "en" : "zh-CN"];
  const logo = useBaseUrl("img/fafa.svg");

  return (
    <Layout title={content.lead} description={content.description}>
      <main>
        <header className={styles.hero}>
          <div className={clsx("container", styles.heroInner)}>
            <div className={styles.heroCopy}>
              <p className={styles.eyebrow}>{content.lead}</p>
              <Heading as="h1" className={styles.title}>
                {content.title}
              </Heading>
              <p className={styles.tagline}>{content.description}</p>
              <div className={styles.actions}>
                <Link className="button button--primary button--lg" to="/guide/getting-started">
                  {content.primaryAction}
                </Link>
                <Link className="button button--secondary button--lg" to="/reference/cli">
                  {content.secondaryAction}
                </Link>
              </div>
            </div>
            <div className={styles.logoFrame} aria-hidden="true">
              <img className={styles.logo} src={logo} alt="" />
            </div>
          </div>
        </header>
        <section className={styles.features} aria-label={content.lead}>
          <div className={clsx("container", styles.featureGrid)}>
            {content.features.map((feature) => (
              <article className={styles.featureCard} key={feature.title}>
                <Heading as="h2">{feature.title}</Heading>
                <p>{feature.description}</p>
              </article>
            ))}
          </div>
        </section>
      </main>
    </Layout>
  );
}
