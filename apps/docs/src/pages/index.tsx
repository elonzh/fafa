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
    description: "在本地写作、预览和校验，只在明确确认后投递到微信公众号草稿箱。",
    primaryAction: "开始使用",
    secondaryAction: "查看项目配置",
    features: [
      {
        title: "本地内容是权威来源",
        description: "Markdown、front matter 和项目素材始终留在你的目录或工作区中。",
      },
      {
        title: "CLI 与本地常驻 Web 工作台",
        description: "单一 @elonzh/fafa 包同时提供 CLI、本机常驻多内容库 Web 工作台与 Agent Skills。",
      },
      {
        title: "只投递草稿",
        description: "预检无副作用；真实写入需要明确确认，正式发布仍在公众号后台完成。",
      },
    ],
  },
  en: {
    title: "From Markdown to a WeChat draft",
    lead: "FaFa",
    description:
      "Write, preview and validate locally, then send only to the draft box after explicit confirmation.",
    primaryAction: "Get started",
    secondaryAction: "Configuration reference",
    features: [
      {
        title: "Local content stays authoritative",
        description: "Markdown, front matter and project assets remain in your own directory or workspace.",
      },
      {
        title: "CLI & local Web Workbench",
        description:
          "One @elonzh/fafa package delivers the CLI, a persistent local multi-library Web Workbench, and Agent Skills.",
      },
      {
        title: "Drafts only",
        description:
          "Preflight is side-effect free, remote writes require confirmation, and final publishing stays in WeChat.",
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
                <Link className="button button--secondary button--lg" to="/reference/configuration">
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
