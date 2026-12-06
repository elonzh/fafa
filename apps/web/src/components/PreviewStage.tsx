import { AlertCircle, FileText, Loader2, Moon, RefreshCw } from "lucide-react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusDot, type StatusDotTone } from "@/components/ui/status-dot";
import type { WebTranslator } from "@/i18n";
import { cn } from "@/lib/utils";
import type { ExportAppearance, PreviewData, PreviewDevice } from "@/types";

interface PreviewStageProps {
  t: WebTranslator;
  preview: PreviewData | null;
  loading: boolean;
  device: PreviewDevice;
  appearance: ExportAppearance;
  syncStatus: "connecting" | "connected" | "disconnected";
  lastSyncedTime: string | null;
  error: string | null;
  onRetry?: () => void;
}

function syncFrameStyles(doc: Document, device: PreviewDevice): void {
  const padding = device === "mobile" ? "20px" : "32px";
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

export function PreviewStage({
  t,
  preview,
  loading,
  device,
  appearance,
  syncStatus,
  lastSyncedTime,
  error,
  onRetry,
}: PreviewStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const lastArticleRef = useRef<string | null>(null);
  const savedScrollTopRef = useRef<number>(0);

  // Capture scroll position immediately before srcdoc updates for the same article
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

  // Smoothly re-sync padding & height on desktop/mobile switch without reloading srcdoc
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame?.contentDocument) return;
    syncFrameStyles(frame.contentDocument, device);
    const frameId = requestAnimationFrame(() => {
      const h = frame.contentDocument?.documentElement?.scrollHeight ?? 0;
      if (h > 0) {
        frame.style.height = `${Math.max(h + 16, 480)}px`;
      }
    });
    return () => cancelAnimationFrame(frameId);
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
    setTimeout(updateHeight, 90);
  }

  const isNightMat = appearance === "night";
  const widthLabel = device === "mobile" ? t("preview.mobileWidth") : t("preview.desktopWidth");

  const syncTone: StatusDotTone =
    syncStatus === "connected" ? "ok" : syncStatus === "connecting" ? "loading" : "err";
  const syncLabel =
    lastSyncedTime && syncStatus === "connected"
      ? t("sync.syncedAt", { time: lastSyncedTime })
      : syncStatus === "connected"
        ? t("sync.connected")
        : syncStatus === "connecting"
          ? t("sync.connecting")
          : t("sync.disconnected");

  const pillClass = isNightMat ? "proof-pill-night" : "proof-pill";
  const pillMutedClass = isNightMat ? "proof-pill-night-muted" : "proof-pill-muted";

  return (
    <div
      ref={stageRef}
      data-appearance={appearance}
      className={cn(
        "min-h-0 flex-1 overflow-y-auto px-4 py-5 transition-colors duration-200 sm:px-6 lg:px-8",
        isNightMat ? "proof-mat-night" : "proof-mat-day",
      )}
    >
      <div
        className={cn(
          "mx-auto w-full transition-[max-width] duration-200",
          device === "mobile" ? "max-w-[390px]" : "max-w-[760px]",
        )}
      >
        {error ? (
          <div className="mb-4">
            <Alert variant="destructive">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{error}</span>
                {onRetry ? (
                  <Button type="button" variant="outline" size="xs" onClick={onRetry}>
                    <RefreshCw className="size-3" />
                    <span>{t("preview.retry")}</span>
                  </Button>
                ) : null}
              </div>
            </Alert>
          </div>
        ) : null}

        {!preview && loading ? (
          <div className="flex min-h-[360px] flex-col items-center justify-center gap-3 rounded-[10px] border border-border bg-card px-6 py-12 text-center">
            <Loader2 className="size-5 animate-spin text-brand" aria-hidden="true" />
            <p className="text-xs text-muted-foreground">{t("preview.loading")}</p>
          </div>
        ) : !preview ? (
          <div className="py-12">
            <EmptyState
              icon={error ? <AlertCircle className="size-4" /> : <FileText className="size-4" />}
              title={error ? t("preview.retry") : t("article.selectPrompt")}
              action={
                error && onRetry ? (
                  <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                    <RefreshCw className="size-3.5" />
                    <span>{t("preview.retry")}</span>
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className={cn("proof-frame flex flex-col", isNightMat && "proof-frame-night")}>
            {/* Unified flush specimen ruler header */}
            <div className={cn("proof-ruler relative px-4 py-2.5", isNightMat && "proof-ruler-night")}>
              <div className="flex items-center justify-between gap-3">
                <h1
                  className="min-w-0 flex-1 truncate text-[14px] font-semibold tracking-[-0.015em]"
                  title={preview.title}
                >
                  {preview.title}
                </h1>
                <span
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 rounded px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums",
                    pillMutedClass,
                  )}
                >
                  <StatusDot tone={syncTone} size="sm" />
                  <span>{syncLabel}</span>
                </span>
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <span
                  className={cn(
                    "hidden items-center rounded px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums sm:inline-flex",
                    pillClass,
                  )}
                >
                  {widthLabel}
                </span>
                <span
                  className={cn(
                    "inline-flex items-center rounded px-1.5 py-0.5 text-[11px] leading-none font-medium",
                    pillClass,
                  )}
                >
                  {preview.theme.name}
                </span>
                <span
                  className={cn(
                    "inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[11px] leading-none",
                    pillMutedClass,
                  )}
                >
                  {preview.codeTheme.name}
                </span>
                <span
                  className={cn(
                    "inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums",
                    pillMutedClass,
                  )}
                  title={preview.buildHash}
                >
                  {t("preview.hash", { hash: preview.buildHash.slice(0, 8) })}
                </span>
                {isNightMat ? (
                  <span
                    title={t("preview.nightNotice")}
                    className={cn(
                      "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] leading-none",
                      pillMutedClass,
                    )}
                  >
                    <Moon className="proof-night-accent size-3 shrink-0" aria-hidden="true" />
                    <span>{t("preview.nightBadge")}</span>
                  </span>
                ) : null}
                {loading ? <Badge variant="accent">{t("sync.reloading")}</Badge> : null}
              </div>

              {loading ? (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden bg-brand/15"
                >
                  <div className="h-full w-1/3 bg-brand animate-sync-shimmer" />
                </div>
              ) : null}
            </div>

            {/* Immutable light WeChat article sheet */}
            <div className="bg-white">
              <iframe
                ref={frameRef}
                id="fafa-preview-frame"
                title={preview.title || "WeChat Preview"}
                sandbox="allow-same-origin"
                srcDoc={preview.previewHtml}
                onLoad={handleFrameLoad}
                className="block min-h-[480px] w-full border-0 bg-white"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
