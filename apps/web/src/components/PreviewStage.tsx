import { useEffect, useLayoutEffect, useRef } from "react";
import type { WebTranslator } from "../i18n";
import type { ExportAppearance, PreviewData, PreviewDevice } from "../types";

interface PreviewStageProps {
  t: WebTranslator;
  preview: PreviewData | null;
  loading: boolean;
  device: PreviewDevice;
  appearance: ExportAppearance;
  error: string | null;
}

function syncFrameStyles(doc: Document, device: PreviewDevice): void {
  const padding = device === "mobile" ? "20px" : "28px";
  let styleEl = doc.getElementById("fafa-web-viewport-style");
  if (!styleEl) {
    styleEl = doc.createElement("style");
    styleEl.id = "fafa-web-viewport-style";
    doc.head?.appendChild(styleEl);
  }
  styleEl.textContent = `
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      overflow: hidden !important;
    }
    .shell {
      box-sizing: border-box !important;
      max-width: none !important;
      margin: 0 !important;
      padding: ${padding} !important;
      box-shadow: none !important;
      background: #ffffff !important;
    }
  `;
}

export function PreviewStage({ t, preview, loading, device, appearance, error }: PreviewStageProps) {
  const stageRef = useRef<HTMLElement | null>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const lastArticleRef = useRef<string | null>(null);
  const savedScrollTopRef = useRef<number>(0);

  // Capture current scroll position right before srcdoc updates for the same article
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage || !preview) return;
    if (lastArticleRef.current === preview.articlePath) {
      savedScrollTopRef.current = stage.scrollTop;
    } else {
      savedScrollTopRef.current = 0;
      stage.scrollTop = 0;
      lastArticleRef.current = preview.articlePath;
    }
  }, [preview]);

  // Update viewport padding & height smoothly when switching 760px / 390px without reloading srcdoc
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame?.contentDocument) return;
    syncFrameStyles(frame.contentDocument, device);
    requestAnimationFrame(() => {
      const h = frame.contentDocument?.documentElement?.scrollHeight ?? 0;
      if (h > 0) frame.style.height = `${Math.max(h + 16, 480)}px`;
    });
  }, [device]);

  function handleFrameLoad() {
    const frame = frameRef.current;
    const stage = stageRef.current;
    if (!frame?.contentDocument) return;
    syncFrameStyles(frame.contentDocument, device);
    const updateHeight = () => {
      const doc = frame.contentDocument;
      if (!doc) return;
      const height = Math.max(doc.body?.scrollHeight ?? 0, doc.documentElement?.scrollHeight ?? 0);
      if (height > 0) {
        frame.style.height = `${Math.max(height + 16, 480)}px`;
      }
      if (stage && savedScrollTopRef.current > 0) {
        stage.scrollTop = savedScrollTopRef.current;
      }
    };
    updateHeight();
    // Re-measure shortly after images/fonts settle inside srcdoc
    setTimeout(updateHeight, 80);
  }

  return (
    <main ref={stageRef} className="stage">
      {appearance === "night" ? <div className="stage-night-note">{t("preview.nightNotice")}</div> : null}

      {error ? <div className="stage-banner alert alert-danger">{error}</div> : null}

      {!preview && loading ? (
        <div className="stage-empty">
          <div className="spinner" />
          <p>{t("preview.loading")}</p>
        </div>
      ) : !preview ? (
        <div className="stage-empty">
          <p>{t("article.selectPrompt")}</p>
        </div>
      ) : (
        <div className="viewport-wrapper">
          <div className="viewport-meta">
            <span className="viewport-title" title={preview.title}>
              {preview.title}
            </span>
            <div className="viewport-badges">
              <span className="pill">{preview.theme.name}</span>
              <span className="pill pill-mono">
                {t("preview.hash", { hash: preview.buildHash.slice(0, 10) })}
              </span>
              {loading ? <span className="pill pill-accent">{t("sync.reloading")}</span> : null}
            </div>
          </div>

          <div className="viewport" data-device={device}>
            <iframe
              ref={frameRef}
              id="fafa-preview-frame"
              title={preview.title || "WeChat Preview"}
              sandbox="allow-same-origin"
              srcDoc={preview.previewHtml}
              onLoad={handleFrameLoad}
            />
          </div>
        </div>
      )}
    </main>
  );
}
