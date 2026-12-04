import type { OrcaWorkerApi } from "orca/worker";
import { FaFaOrcaController, type FaFaOrcaDependencies } from "./controller.ts";
import "./protocol.ts";

let activeDisposables: { dispose(): void }[] = [];

export function createWorkerActivation(dependencies: FaFaOrcaDependencies = {}) {
  return function activate(orca: OrcaWorkerApi): void {
    const controller = new FaFaOrcaController(orca, dependencies);

    orca.panels.handle("fafa.state", async (input) => controller.getState(input?.locale));
    orca.panels.handle("fafa.refresh", async (input) => controller.refresh(input?.locale));
    orca.panels.handle("fafa.selectProject", async (input) =>
      controller.selectProject(input.root, input.locale),
    );
    orca.panels.handle("fafa.selectArticle", async (input) =>
      controller.selectArticle(input.root, input.articlePath, input.locale),
    );
    orca.panels.handle("fafa.initLibrary", async (input) =>
      controller.initLibrary(input?.root, input?.locale),
    );
    orca.panels.handle("fafa.openConfig", async (input) => controller.openConfig(input?.root));
    orca.panels.handle("fafa.openArticle", async (input) =>
      controller.openArticle(input.root, input.articlePath),
    );
    orca.panels.handle("fafa.setProjectDefaults", async (input) => controller.setProjectDefaults(input));
    orca.panels.handle("fafa.setArticleOption", async (input) => controller.setArticleOption(input));
    orca.panels.handle("fafa.checkArticle", async (input) =>
      controller.checkArticle(input.root, input.articlePath),
    );
    orca.panels.handle("fafa.previewBuild", async (input) => {
      try {
        return await controller.buildPreview(input?.root, input?.articlePath, input?.locale);
      } catch (error) {
        if (
          error &&
          typeof error === "object" &&
          "code" in error &&
          (error.code === "PROJECT_NOT_FOUND" || error.code === "ARTICLE_NOT_FOUND")
        ) {
          return null;
        }
        throw error;
      }
    });
    orca.panels.handle("fafa.previewChunk", async (input) =>
      controller.getPreviewChunk(input.token, input.index),
    );
    orca.panels.handle("fafa.exportArticle", async (input) => controller.exportArticle(input));
    orca.panels.handle("fafa.inspectBrowser", async () => controller.inspectBrowser());
    orca.panels.handle("fafa.installBrowser", async () => controller.installBrowser());
    orca.panels.handle("fafa.planDraft", async (input) => controller.planDraft(input));
    orca.panels.handle("fafa.pushDraft", async (input) => controller.pushDraft(input));
    orca.panels.handle("fafa.selectAccount", async (input) =>
      controller.selectAccount(input.root, input.accountId, input.locale),
    );
    orca.panels.handle("fafa.upsertAccount", async (input) => controller.upsertAccount(input));
    orca.panels.handle("fafa.removeAccount", async (input) =>
      controller.removeAccount(input.accountId, input.confirmed, input.locale),
    );
    orca.panels.handle("fafa.probeAccount", async (input) => controller.probeAccount(input.accountId));

    orca.commands.register("fafa.refresh", async () => {
      const state = await controller.refresh(undefined, "command.refresh");
      return `FaFa refreshed (${state.projects.length} libraries)`;
    });

    orca.commands.register("fafa.initializeLibrary", async () => {
      const state = await controller.initLibrary();
      return `Initialized FaFa library at ${state.activeProjectRoot ?? ""}`;
    });

    orca.commands.register("fafa.openConfig", async () => {
      const result = await controller.openConfig();
      return result.opened ? `Opened ${result.path}` : `Config at ${result.path}`;
    });

    orca.commands.register("fafa.checkActiveArticle", async () => {
      const state = await controller.getState();
      if (!state.activeProjectRoot || !state.selectedArticlePath) {
        return "No active FaFa article selected.";
      }
      const check = await controller.checkArticle(state.activeProjectRoot, state.selectedArticlePath);
      return check.ok
        ? `Check passed: ${check.title} (${check.warningCount} warnings)`
        : `Check failed: ${check.title} (${check.errorCount} errors, ${check.warningCount} warnings)`;
    });

    orca.commands.register("fafa.previewActiveArticle", async () => {
      const state = await controller.getState();
      if (!state.activeProjectRoot || !state.selectedArticlePath) {
        return "No active FaFa article selected.";
      }
      orca.panels.post("fafa.previewRequested", {
        root: state.activeProjectRoot,
        articlePath: state.selectedArticlePath,
      });
      return `Preview refreshed: ${state.selectedArticlePath}`;
    });

    orca.commands.register("fafa.planActiveDraft", async () => {
      const state = await controller.getState();
      if (!state.activeProjectRoot || !state.selectedArticlePath) {
        return "No active FaFa article selected.";
      }
      const plan = await controller.planDraft({
        root: state.activeProjectRoot,
        articlePath: state.selectedArticlePath,
        ...(state.selectedAccountId ? { accountId: state.selectedAccountId } : {}),
      });
      return `Preflight ${plan.action} for ${plan.accountName} (${plan.uploads} uploads, ${plan.reusedUploads} reused, hash ${plan.buildHash.slice(0, 10)})`;
    });

    orca.commands.register("fafa.installExportBrowser", async () => {
      const installed = await controller.installBrowser();
      return `Export browser installed (${installed.browser.source ?? "managed"})`;
    });

    activeDisposables = [
      orca.events.on("workspace.changed", async () => {
        await controller.refresh(undefined, "workspace.changed");
      }),
      orca.events.on("workspace.created", async () => {
        await controller.refresh(undefined, "workspace.created");
      }),
      orca.events.on("workspace.removed", async () => {
        await controller.refresh(undefined, "workspace.removed");
      }),
      orca.settings.onDidChange(async () => {
        await controller.refresh(undefined, "settings.changed");
      }),
    ];

    void controller.getState().catch((error) => {
      orca.log(`Initial state load failed: ${error instanceof Error ? error.message : String(error)}`);
    });
  };
}

export default createWorkerActivation();

export function deactivate(): void {
  for (const disposable of activeDisposables) {
    disposable.dispose();
  }
  activeDisposables = [];
}
