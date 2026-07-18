import type { BuildResult } from "@fafa/application";
import * as vscode from "vscode";
import { injectPreviewCsp } from "./model.js";

interface PreviewEntry {
  root: string;
  articlePath: string;
  panel: vscode.WebviewPanel;
}

function previewKey(root: string, articlePath: string): string {
  return `${root}\0${articlePath}`;
}

export class PreviewManager implements vscode.Disposable {
  private readonly entries = new Map<string, PreviewEntry>();

  open(root: string, articlePath: string, build: BuildResult): void {
    const key = previewKey(root, articlePath);
    const current = this.entries.get(key);
    if (current) {
      current.panel.reveal(vscode.ViewColumn.Beside, true);
      this.update(current.panel, build);
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      "fafa.preview",
      `FaFa: ${build.metadata.title}`,
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
      { enableScripts: false, retainContextWhenHidden: true, localResourceRoots: [] },
    );
    this.entries.set(key, { root, articlePath, panel });
    panel.onDidDispose(() => this.entries.delete(key));
    this.update(panel, build);
  }

  updateOpen(root: string, articlePath: string, build: BuildResult): void {
    const entry = this.entries.get(previewKey(root, articlePath));
    if (entry) this.update(entry.panel, build);
  }

  openArticles(root: string): string[] {
    return [...this.entries.values()]
      .filter((entry) => entry.root === root)
      .map((entry) => entry.articlePath);
  }

  dispose(): void {
    for (const { panel } of this.entries.values()) panel.dispose();
    this.entries.clear();
  }

  private update(panel: vscode.WebviewPanel, build: BuildResult): void {
    panel.title = `FaFa: ${build.metadata.title}`;
    panel.webview.html = injectPreviewCsp(build.previewHtml, panel.webview.cspSource);
  }
}
